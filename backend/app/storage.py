import io
import re
import uuid
from pathlib import Path

from docx import Document as DocxDocument
from pypdf import PdfReader
from sqlalchemy import delete
from sqlalchemy.orm import Session

from .ai_service import embed_text, extract_pdf_text_via_gemini_vision
from .config import settings
from .models import Document, DocumentChunk

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md"}

INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"disregard\s+(all\s+)?above\s+(rules|instructions)", re.IGNORECASE),
    re.compile(r"you\s+are\s+now\s+(a|an)\s+", re.IGNORECASE),
    re.compile(r"system\s*prompt\s*:", re.IGNORECASE),
    re.compile(r"<\|im_start\|>", re.IGNORECASE),
    re.compile(r"<\|im_end\|>", re.IGNORECASE),
]


def sanitize_document_text(raw: str) -> str:
    clean = raw.replace("\x00", "").strip()
    for pat in INJECTION_PATTERNS:
        clean = pat.sub("[filtered-directive]", clean)
    return clean


def save_uploaded_file(content: bytes, original_filename: str) -> str:
    settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    ext = Path(original_filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError("Unsupported file extension.")
    safe_name = f"{uuid.uuid4()}{ext}"
    target_path = (settings.UPLOAD_DIR / safe_name).resolve()
    if not target_path.is_relative_to(settings.UPLOAD_DIR):
        raise ValueError("Invalid storage path.")
    target_path.write_bytes(content)
    return safe_name


def resolve_stored_file_path(storage_key: str | None) -> Path | None:
    if not storage_key or not storage_key.strip():
        return None
    base_name = Path(storage_key.strip()).name
    resolved = (settings.UPLOAD_DIR / base_name).resolve()
    if not resolved.is_relative_to(settings.UPLOAD_DIR):
        return None
    if not resolved.exists() or not resolved.is_file():
        return None
    return resolved


def delete_stored_file(storage_key: str | None) -> None:
    resolved = resolve_stored_file_path(storage_key)
    if resolved:
        resolved.unlink(missing_ok=True)


def extract_pages_from_bytes(content: bytes, file_type: str) -> list[tuple[int, str]]:
    if file_type == "pdf":
        reader = PdfReader(io.BytesIO(content))
        pages: list[tuple[int, str]] = []
        for idx, page in enumerate(reader.pages, start=1):
            txt = sanitize_document_text(page.extract_text() or "")
            if txt:
                pages.append((idx, txt))
        if sum(len(t) for _, t in pages) >= 20:
            return pages
        if len(content) <= 15 * 1024 * 1024:
            vision_pages = extract_pdf_text_via_gemini_vision(content)
            return [(p, sanitize_document_text(t)) for p, t in vision_pages if sanitize_document_text(t)]
        return pages

    if file_type == "docx":
        doc = DocxDocument(io.BytesIO(content))
        clean = sanitize_document_text("\n".join(p.text for p in doc.paragraphs if p.text))
    else:
        clean = sanitize_document_text(content.decode("utf-8", errors="replace"))

    if not clean:
        return []
    return [(page_num, clean[i : i + 1800]) for page_num, i in enumerate(range(0, len(clean), 1800), start=1)]


def split_into_chunks(pages: list[tuple[int, str]]) -> list[tuple[int, str]]:
    chunks: list[tuple[int, str]] = []
    max_len = 900
    overlap = 140
    for page_num, raw_text in pages:
        normalized = re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]+", " ", raw_text.replace("\r\n", "\n"))).strip()
        if not normalized:
            continue
        if len(normalized) <= max_len:
            chunks.append((page_num, normalized))
            continue
        start = 0
        while start < len(normalized):
            end = min(len(normalized), start + max_len)
            if end < len(normalized):
                min_accept = start + int(max_len * 0.55)
                para_break = normalized.rfind("\n\n", start, end)
                sent_break = max(
                    normalized.rfind(". ", start, end),
                    normalized.rfind("? ", start, end),
                    normalized.rfind("! ", start, end),
                )
                space_break = normalized.rfind(" ", start, end)
                if para_break >= min_accept:
                    end = para_break + 2
                elif sent_break >= min_accept:
                    end = sent_break + 2
                elif space_break >= min_accept:
                    end = space_break + 1
            piece = normalized[start:end].strip()
            if piece:
                chunks.append((page_num, piece))
            if end >= len(normalized):
                break
            next_start = max(start + 1, end - overlap)
            if next_start < len(normalized) and normalized[next_start] != " ":
                next_space = normalized.find(" ", next_start, end)
                if next_space != -1:
                    next_start = next_space + 1
            start = next_start
    return chunks


def process_uploaded_document(doc_id: int, content: bytes, file_type: str) -> None:
    from .database import SessionLocal

    with SessionLocal() as db:
        doc = db.get(Document, doc_id)
        if not doc:
            return
        try:
            doc.processing_status = "processing"
            db.commit()

            pages = extract_pages_from_bytes(content, file_type)
            if not pages:
                doc.processing_status = "failed"
                doc.error_message = "No readable text could be extracted from this file."
                db.commit()
                return

            full_text = "\n\n".join(f"[Page {p}]\n{t}" for p, t in pages)
            chunks = split_into_chunks(pages)

            db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == doc_id))
            for idx, (page_num, chunk_text) in enumerate(chunks):
                vec = embed_text(chunk_text, "RETRIEVAL_DOCUMENT") if idx < 120 else None
                db.add(
                    DocumentChunk(
                        document_id=doc_id,
                        chunk_index=idx,
                        page_number=page_num,
                        content=chunk_text,
                        token_count=len(chunk_text.split()),
                        embedding=vec,
                    )
                )

            doc.processing_status = "completed"
            doc.page_count = len(pages)
            doc.extracted_text = full_text
            doc.error_message = ""
            db.commit()
        except Exception as exc:
            doc.processing_status = "failed"
            doc.error_message = str(exc)[:400]
            db.commit()
