import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session

from ..ai_service import (
    AiServiceError,
    ask_study_assistant,
    compute_weakness_and_adaptive_profile,
    generate_ai_study_plan,
    generate_flashcards_from_text,
    generate_quiz_questions,
    generate_study_notes,
)
from ..auth import get_current_user, log_audit
from ..config import settings
from ..database import get_db
from ..models import (
    Answer,
    Assignment,
    AssignmentSubmission,
    AuditLog,
    ContentReport,
    Conversation,
    Course,
    DiscussionComment,
    DiscussionLike,
    DiscussionPost,
    Document,
    DocumentChunk,
    Enrollment,
    Flashcard,
    Message,
    Note,
    Notification,
    Payment,
    Question,
    Quiz,
    QuizAttempt,
    StudyPlan,
    StudyTask,
    Subscription,
    User,
)
from ..schemas import (
    AssignmentSubmitRequest,
    AssistantAskRequest,
    CommunityCommentCreateRequest,
    CommunityPostCreateRequest,
    CommunityReportRequest,
    ConversationCreateRequest,
    DocumentUpdateRequest,
    EnrollCourseRequest,
    FlashcardCreateRequest,
    FlashcardGenerateRequest,
    FlashcardReviewRequest,
    NoteGenerateRequest,
    NoteUpdateRequest,
    QuizGenerateRequest,
    QuizSubmitRequest,
    StudyPlanRequest,
    StudyTaskCreateRequest,
    StudyTaskUpdateRequest,
    SubscriptionUpgradeRequest,
)
from ..storage import delete_stored_file, process_uploaded_document, resolve_stored_file_path, save_uploaded_file

router = APIRouter(prefix="/api", tags=["student"])


def _doc_dict(doc: Document, include_text: bool = False) -> dict:
    payload = {
        "id": doc.id,
        "user_id": doc.user_id,
        "course_id": doc.course_id,
        "title": doc.title,
        "original_filename": doc.original_filename,
        "file_type": doc.file_type,
        "file_size_bytes": doc.file_size_bytes,
        "subject": doc.subject,
        "page_count": doc.page_count,
        "processing_status": doc.processing_status,
        "error_message": doc.error_message,
        "has_file": 1 if doc.storage_path else 0,
        "created_at": doc.created_at.isoformat(),
        "updated_at": doc.updated_at.isoformat(),
    }
    if include_text:
        payload["extracted_text"] = doc.extracted_text
    return payload


def _task_dict(t: StudyTask) -> dict:
    return {
        "id": t.id,
        "plan_id": t.plan_id,
        "user_id": t.user_id,
        "subject": t.subject,
        "title": t.title,
        "scheduled_date": t.scheduled_date.isoformat(),
        "duration_mins": t.duration_mins,
        "priority": t.priority,
        "is_completed": 1 if t.is_completed else 0,
        "reminder_enabled": 1 if t.reminder_enabled else 0,
        "created_at": t.created_at.isoformat(),
    }


def _flashcard_dict(c: Flashcard) -> dict:
    return {
        "id": c.id,
        "subject": c.subject,
        "question": c.question,
        "answer": c.answer,
        "is_favorite": 1 if c.is_favorite else 0,
        "interval_days": c.interval_days,
        "correct_count": c.correct_count,
        "incorrect_count": c.incorrect_count,
        "next_review_at": c.next_review_at.isoformat(),
    }


# 1. STUDENT DASHBOARD
@router.get("/student/dashboard")
def student_dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc_count = db.scalar(select(func.count(Document.id)).where(Document.user_id == user.id)) or 0
    completed_mins = (
        db.scalar(
            select(func.coalesce(func.sum(StudyTask.duration_mins), 0)).where(
                StudyTask.user_id == user.id, StudyTask.is_completed.is_(True)
            )
        )
        or 0
    )
    attempt_count = db.scalar(select(func.count(QuizAttempt.id)).where(QuizAttempt.user_id == user.id)) or 0
    avg_score = round(db.scalar(select(func.avg(QuizAttempt.score_pct)).where(QuizAttempt.user_id == user.id)) or 0)

    study_hours = round((completed_mins + attempt_count * 25 + doc_count * 45) / 60, 1)

    upcoming_exams = [
        {
            "id": p.id,
            "subject": p.subject,
            "exam_date": p.exam_date.isoformat(),
            "daily_target_mins": p.daily_target_mins,
            "ai_strategy_summary": p.ai_strategy_summary,
        }
        for p in db.scalars(
            select(StudyPlan).where(StudyPlan.user_id == user.id).order_by(StudyPlan.exam_date.asc()).limit(5)
        ).all()
    ]

    todays_tasks = [
        _task_dict(t)
        for t in db.scalars(
            select(StudyTask)
            .where(StudyTask.user_id == user.id)
            .order_by(StudyTask.is_completed.asc(), StudyTask.scheduled_date.asc())
            .limit(8)
        ).all()
    ]

    recent_activities = [
        {
            "action": a.action,
            "resource_type": a.resource_type,
            "created_at": a.created_at.isoformat(),
        }
        for a in db.scalars(
            select(AuditLog).where(AuditLog.user_id == user.id).order_by(desc(AuditLog.id)).limit(6)
        ).all()
    ]

    course_rows = db.execute(
        select(Course.id, Course.code, Course.title, Course.subject, Enrollment.progress_pct)
        .join(Enrollment, Enrollment.course_id == Course.id)
        .where(Enrollment.student_id == user.id)
    ).all()
    enrolled_courses = [
        {"id": cid, "code": code, "title": title, "subject": subj, "progress_pct": prog}
        for cid, code, title, subj, prog in course_rows
    ]

    weakness = compute_weakness_and_adaptive_profile(db, user.id)
    return {
        "metrics": {
            "totalDocuments": doc_count,
            "totalStudyHours": study_hours,
            "completedQuizzes": attempt_count,
            "averageQuizScore": avg_score,
        },
        "upcomingExams": upcoming_exams,
        "todaysTasks": todays_tasks,
        "recentActivities": recent_activities,
        "enrolledCourses": enrolled_courses,
        "weakness": weakness,
    }


# 2. SMART DOCUMENT MANAGEMENT & COURSE ENROLLMENT
@router.get("/documents")
def list_documents(
    search: str = Query(default=""),
    subject: str = Query(default=""),
    includeEnrolled: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if includeEnrolled:
        enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
        stmt = select(Document).where(or_(Document.user_id == user.id, Document.course_id.in_(enrolled_ids)))
    else:
        stmt = select(Document).where(Document.user_id == user.id)
    if search.strip():
        pat = f"%{search.strip()}%"
        stmt = stmt.where(or_(Document.title.ilike(pat), Document.original_filename.ilike(pat), Document.subject.ilike(pat)))
    if subject.strip() and subject.strip() != "All Subjects":
        stmt = stmt.where(Document.subject == subject.strip())
    docs = db.scalars(stmt.order_by(desc(Document.id))).all()
    return {"documents": [_doc_dict(d) for d in docs]}


@router.post("/documents/upload", status_code=status.HTTP_201_CREATED)
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title: str = Form(default=""),
    subject: str = Form(default="General"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = db.scalar(select(Subscription).where(Subscription.user_id == user.id))
    current_docs = db.scalar(select(func.count(Document.id)).where(Document.user_id == user.id)) or 0
    if sub and current_docs >= sub.doc_limit:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Document limit reached ({sub.doc_limit} files on {sub.plan_tier} plan). Delete old files or upgrade your plan.",
        )

    filename = file.filename or "upload.pdf"
    ext = Path(filename).suffix.lower().lstrip(".")
    if ext not in {"pdf", "docx", "txt", "md"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF, DOCX, TXT, and MD files are supported.",
        )

    content = await file.read()
    if len(content) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File exceeds 15 MB limit.")

    storage_path = save_uploaded_file(content, filename)
    doc = Document(
        user_id=user.id,
        title=title.strip() or Path(filename).stem,
        original_filename=filename,
        storage_path=storage_path,
        file_type=ext,
        file_size_bytes=len(content),
        subject=subject.strip() or "General",
        processing_status="uploading",
    )
    try:
        db.add(doc)
        db.commit()
        db.refresh(doc)
    except Exception:
        delete_stored_file(storage_path)
        raise

    log_audit(db, user.id, "DOCUMENT_UPLOADED", "document", str(doc.id), {"filename": filename, "subject": doc.subject})
    background_tasks.add_task(process_uploaded_document, doc.id, content, ext)
    return {"document": _doc_dict(doc)}


@router.get("/documents/{doc_id}/download")
def download_document(doc_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    authorized = doc.user_id == user.id or user.role == "admin"
    if not authorized and doc.course_id:
        enrolled = db.scalar(
            select(Enrollment.id).where(Enrollment.course_id == doc.course_id, Enrollment.student_id == user.id)
        )
        authorized = bool(enrolled)
    if not authorized:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have permission to download this document.")

    file_path = resolve_stored_file_path(doc.storage_path)
    if not file_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original binary file is not stored on disk for this document.",
        )
    return FileResponse(path=file_path, filename=Path(doc.original_filename).name)


@router.get("/documents/{doc_id}")
def get_document(doc_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
    doc = db.scalar(
        select(Document).where(
            Document.id == doc_id,
            or_(Document.user_id == user.id, Document.course_id.in_(enrolled_ids)),
        )
    )
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    chunk_count = db.scalar(select(func.count(DocumentChunk.id)).where(DocumentChunk.document_id == doc.id)) or 0
    return {"document": _doc_dict(doc, include_text=True), "chunkCount": chunk_count}


@router.post("/documents/{doc_id}/reprocess")
def reprocess_document(
    doc_id: int,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.user_id == user.id))
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    file_path = resolve_stored_file_path(doc.storage_path)
    if not file_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original file binary is not stored on disk for reprocessing.",
        )
    content = file_path.read_bytes()
    doc.processing_status = "processing"
    doc.error_message = ""
    db.commit()
    db.refresh(doc)
    background_tasks.add_task(process_uploaded_document, doc.id, content, doc.file_type)
    log_audit(db, user.id, "DOCUMENT_REPROCESSED", "document", str(doc.id))
    return {"ok": True, "document": _doc_dict(doc)}


@router.patch("/documents/{doc_id}")
def update_document(
    doc_id: int,
    payload: DocumentUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.user_id == user.id))
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    if payload.title and payload.title.strip():
        doc.title = payload.title.strip()
    if payload.subject and payload.subject.strip():
        doc.subject = payload.subject.strip()
    db.commit()
    db.refresh(doc)
    log_audit(db, user.id, "DOCUMENT_UPDATED", "document", str(doc.id))
    return {"document": _doc_dict(doc)}


@router.delete("/documents/{doc_id}")
def delete_document(doc_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.user_id == user.id))
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    storage_key = doc.storage_path
    db.delete(doc)
    db.commit()
    delete_stored_file(storage_key)
    log_audit(db, user.id, "DOCUMENT_DELETED", "document", str(doc_id))
    return {"ok": True}


@router.post("/courses/enroll", status_code=status.HTTP_201_CREATED)
def enroll_course(payload: EnrollCourseRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    course = db.scalar(
        select(Course).where(func.upper(Course.enrollment_code) == payload.enrollmentCode.strip().upper())
    )
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No course found for that enrollment code.")
    existing = db.scalar(
        select(Enrollment.id).where(Enrollment.course_id == course.id, Enrollment.student_id == user.id)
    )
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You are already enrolled in this course.")
    db.add(Enrollment(course_id=course.id, student_id=user.id, progress_pct=0))
    db.commit()
    log_audit(db, user.id, "COURSE_ENROLLED", "course", str(course.id))
    return {"course": {"id": course.id, "code": course.code, "title": course.title, "subject": course.subject}}


@router.get("/assignments")
def list_student_assignments(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Assignment, Course.code, Course.title, Course.subject, AssignmentSubmission)
        .join(Enrollment, (Enrollment.course_id == Assignment.course_id) & (Enrollment.student_id == user.id))
        .join(Course, Course.id == Assignment.course_id)
        .outerjoin(
            AssignmentSubmission,
            (AssignmentSubmission.assignment_id == Assignment.id) & (AssignmentSubmission.student_id == user.id),
        )
        .order_by(Assignment.due_date.asc(), desc(Assignment.id))
    ).all()
    return {
        "assignments": [
            {
                "id": a.id,
                "course_id": a.course_id,
                "course_code": c_code,
                "course_title": c_title,
                "subject": subj,
                "title": a.title,
                "description": a.description,
                "due_date": a.due_date.isoformat(),
                "max_score": a.max_score,
                "created_at": a.created_at.isoformat(),
                "submission_id": sub.id if sub else None,
                "submission_text": sub.submission_text if sub else None,
                "score": sub.score if sub else None,
                "teacher_feedback": sub.teacher_feedback if sub else None,
                "submitted_at": sub.submitted_at.isoformat() if sub else None,
            }
            for a, c_code, c_title, subj, sub in rows
        ]
    }


@router.post("/assignments/{assignment_id}/submit")
def submit_student_assignment(
    assignment_id: int,
    payload: AssignmentSubmitRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    asg = db.scalar(
        select(Assignment)
        .join(Enrollment, (Enrollment.course_id == Assignment.course_id) & (Enrollment.student_id == user.id))
        .where(Assignment.id == assignment_id)
    )
    if not asg:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found or you are not enrolled in this course.",
        )

    existing = db.scalar(
        select(AssignmentSubmission).where(
            AssignmentSubmission.assignment_id == assignment_id, AssignmentSubmission.student_id == user.id
        )
    )
    if existing and existing.score is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This assignment has already been graded and cannot be modified.",
        )

    text = payload.submissionText.strip()
    if existing:
        existing.submission_text = text
        existing.submitted_at = datetime.now(timezone.utc)
        sub = existing
    else:
        sub = AssignmentSubmission(assignment_id=assignment_id, student_id=user.id, submission_text=text)
        db.add(sub)
    db.flush()

    db.add(
        Notification(
            user_id=asg.teacher_id,
            title="Assignment Submission Received",
            body=f'A student submitted work for "{asg.title}".',
            category="assignment",
        )
    )
    db.commit()
    db.refresh(sub)
    log_audit(db, user.id, "ASSIGNMENT_SUBMITTED", "assignment_submission", str(sub.id), {"assignmentId": assignment_id})
    return {
        "submission": {
            "id": sub.id,
            "assignment_id": sub.assignment_id,
            "student_id": sub.student_id,
            "submission_text": sub.submission_text,
            "score": sub.score,
            "teacher_feedback": sub.teacher_feedback,
            "submitted_at": sub.submitted_at.isoformat(),
        }
    }


# 3. AI STUDY ASSISTANT (RAG)
@router.get("/assistant/conversations")
def list_conversations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    convs = db.scalars(
        select(Conversation).where(Conversation.user_id == user.id).order_by(desc(Conversation.updated_at))
    ).all()
    return {
        "conversations": [
            {
                "id": c.id,
                "document_id": c.document_id,
                "subject": c.subject,
                "title": c.title,
                "created_at": c.created_at.isoformat(),
                "updated_at": c.updated_at.isoformat(),
            }
            for c in convs
        ]
    }


@router.post("/assistant/conversations", status_code=status.HTTP_201_CREATED)
def create_conversation(
    payload: ConversationCreateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    conv = Conversation(
        user_id=user.id,
        document_id=payload.documentId,
        subject=payload.subject or "All Subjects",
        title=(payload.title or "New Study Session").strip(),
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return {"conversation": {"id": conv.id, "title": conv.title, "subject": conv.subject, "document_id": conv.document_id}}


@router.get("/assistant/conversations/{conv_id}/messages")
def get_conversation_messages(conv_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = db.scalar(select(Conversation).where(Conversation.id == conv_id, Conversation.user_id == user.id))
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    msgs = db.scalars(select(Message).where(Message.conversation_id == conv_id).order_by(Message.id.asc())).all()
    return {
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "citations_json": json.dumps(m.citations_json),
                "mode": m.mode,
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ]
    }


@router.post("/assistant/ask")
def ask_assistant(payload: AssistantAskRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.conversationId:
        conv = db.scalar(
            select(Conversation).where(Conversation.id == payload.conversationId, Conversation.user_id == user.id)
        )
        if not conv:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    else:
        conv = Conversation(
            user_id=user.id,
            document_id=payload.documentId,
            subject=payload.subject or "All Subjects",
            title=payload.question.strip()[:60],
        )
        db.add(conv)
        db.commit()
        db.refresh(conv)

    history = [
        {"role": m.role, "content": m.content}
        for m in db.scalars(select(Message).where(Message.conversation_id == conv.id).order_by(Message.id.asc())).all()
    ]
    db.add(Message(conversation_id=conv.id, role="user", content=payload.question.strip(), citations_json=[], mode=payload.mode))
    db.commit()

    try:
        ai_res = ask_study_assistant(
            db, user.id, payload.question.strip(), payload.mode, payload.documentId, payload.subject, history
        )
    except AiServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    db.add(
        Message(
            conversation_id=conv.id,
            role="assistant",
            content=ai_res["answer"],
            citations_json=ai_res["citations"],
            mode=payload.mode,
        )
    )
    conv.updated_at = datetime.now(timezone.utc)
    db.commit()

    msgs = db.scalars(select(Message).where(Message.conversation_id == conv.id).order_by(Message.id.asc())).all()
    return {
        "conversationId": conv.id,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "citations_json": json.dumps(m.citations_json),
                "mode": m.mode,
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
        "meta": {
            "modelUsed": ai_res["modelUsed"],
            "latencyMs": ai_res["latencyMs"],
            "fallbackUsed": ai_res["fallbackUsed"],
        },
    }


# 4. AI NOTES GENERATOR
@router.get("/notes")
def list_notes(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    notes = db.scalars(select(Note).where(Note.user_id == user.id).order_by(desc(Note.updated_at))).all()
    return {
        "notes": [
            {
                "id": n.id,
                "document_id": n.document_id,
                "subject": n.subject,
                "title": n.title,
                "summary_mode": n.summary_mode,
                "content_markdown": n.content_markdown,
                "updated_at": n.updated_at.isoformat(),
            }
            for n in notes
        ]
    }


@router.post("/notes/generate", status_code=status.HTTP_201_CREATED)
def generate_notes(payload: NoteGenerateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
    doc = db.scalar(
        select(Document).where(
            Document.id == payload.documentId,
            or_(Document.user_id == user.id, Document.course_id.in_(enrolled_ids)),
            Document.processing_status == "completed",
        )
    )
    if not doc or not doc.extracted_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please select a completed accessible document with extracted text.",
        )

    try:
        ai_res = generate_study_notes(db, user.id, doc.title, doc.subject, doc.extracted_text, payload.summaryMode)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    mode_label = (
        "Short Summary"
        if payload.summaryMode == "short"
        else ("Exam Revision" if payload.summaryMode == "exam" else "Detailed Notes")
    )
    note = Note(
        user_id=user.id,
        document_id=doc.id,
        subject=doc.subject,
        title=f"{doc.title} — {mode_label}",
        summary_mode=payload.summaryMode,
        content_markdown=ai_res["data"],
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    log_audit(db, user.id, "NOTES_GENERATED", "note", str(note.id), {"mode": payload.summaryMode})
    return {
        "note": {
            "id": note.id,
            "document_id": note.document_id,
            "subject": note.subject,
            "title": note.title,
            "summary_mode": note.summary_mode,
            "content_markdown": note.content_markdown,
            "updated_at": note.updated_at.isoformat(),
        },
        "meta": {"modelUsed": ai_res["model_used"], "latencyMs": ai_res["latency_ms"]},
    }


@router.put("/notes/{note_id}")
def update_note(
    note_id: int, payload: NoteUpdateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    note = db.scalar(select(Note).where(Note.id == note_id, Note.user_id == user.id))
    if not note:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found.")
    if payload.title and payload.title.strip():
        note.title = payload.title.strip()
    if payload.contentMarkdown is not None:
        note.content_markdown = payload.contentMarkdown
    db.commit()
    db.refresh(note)
    return {
        "note": {
            "id": note.id,
            "document_id": note.document_id,
            "subject": note.subject,
            "title": note.title,
            "summary_mode": note.summary_mode,
            "content_markdown": note.content_markdown,
            "updated_at": note.updated_at.isoformat(),
        }
    }


@router.delete("/notes/{note_id}")
def delete_note(note_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    note = db.scalar(select(Note).where(Note.id == note_id, Note.user_id == user.id))
    if not note:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found.")
    db.delete(note)
    db.commit()
    return {"ok": True}


# 5. AI QUIZ GENERATOR & GRADING
@router.get("/quizzes")
def list_quizzes(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
    quiz_rows = db.scalars(
        select(Quiz).where(or_(Quiz.user_id == user.id, Quiz.course_id.in_(enrolled_ids))).order_by(desc(Quiz.id))
    ).all()
    quizzes = []
    for q in quiz_rows:
        q_count = db.scalar(select(func.count(Question.id)).where(Question.quiz_id == q.id)) or 0
        quizzes.append(
            {
                "id": q.id,
                "title": q.title,
                "subject": q.subject,
                "chapter": q.chapter,
                "difficulty": q.difficulty,
                "time_limit_mins": q.time_limit_mins,
                "question_count": q_count,
                "created_at": q.created_at.isoformat(),
            }
        )

    attempt_rows = db.execute(
        select(QuizAttempt, Quiz.title, Quiz.subject, Quiz.chapter, Quiz.difficulty)
        .join(Quiz, Quiz.id == QuizAttempt.quiz_id)
        .where(QuizAttempt.user_id == user.id)
        .order_by(desc(QuizAttempt.id))
    ).all()
    history = [
        {
            "id": a.id,
            "quiz_id": a.quiz_id,
            "quiz_title": q_title,
            "subject": subj,
            "chapter": chap,
            "difficulty": diff,
            "score_pct": a.score_pct,
            "correct_count": a.correct_count,
            "total_questions": a.total_questions,
            "completed_at": a.completed_at.isoformat(),
        }
        for a, q_title, subj, chap, diff in attempt_rows
    ]
    return {"quizzes": quizzes, "history": history}


@router.post("/quizzes/generate", status_code=status.HTTP_201_CREATED)
def generate_quiz(payload: QuizGenerateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
    doc = db.scalar(
        select(Document).where(
            Document.id == payload.documentId,
            or_(Document.user_id == user.id, Document.course_id.in_(enrolled_ids)),
            Document.processing_status == "completed",
        )
    )
    if not doc or not doc.extracted_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select a completed accessible document to generate questions from.",
        )

    quiz_subject = (payload.subject or "").strip() or doc.subject
    quiz_chapter = (payload.chapter or "").strip() or doc.title
    try:
        ai_res = generate_quiz_questions(
            db,
            user.id,
            quiz_subject,
            quiz_chapter,
            payload.difficulty,
            payload.questionCount,
            payload.questionTypes,
            doc.extracted_text,
        )
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    quiz = Quiz(
        user_id=user.id,
        document_id=doc.id,
        title=f"{quiz_chapter} ({payload.difficulty})",
        subject=quiz_subject,
        chapter=quiz_chapter,
        difficulty=payload.difficulty,
        time_limit_mins=payload.timeLimitMins,
    )
    db.add(quiz)
    db.flush()

    created_questions = []
    for item in ai_res["data"]:
        q = Question(
            quiz_id=quiz.id,
            question_type=item["questionType"],
            prompt=item["prompt"],
            options_json=item["options"],
            correct_answer=item["correctAnswer"],
            explanation=item["explanation"],
            topic_tag=item["topicTag"],
        )
        db.add(q)
        created_questions.append(q)
    db.commit()

    log_audit(db, user.id, "QUIZ_GENERATED", "quiz", str(quiz.id), {"difficulty": payload.difficulty})
    return {
        "quiz": {
            "id": quiz.id,
            "title": quiz.title,
            "subject": quiz.subject,
            "chapter": quiz.chapter,
            "difficulty": quiz.difficulty,
            "time_limit_mins": quiz.time_limit_mins,
            "created_at": quiz.created_at.isoformat(),
        },
        "questions": [
            {
                "id": q.id,
                "quiz_id": q.quiz_id,
                "question_type": q.question_type,
                "prompt": q.prompt,
                "options_json": json.dumps(q.options_json),
                "correct_answer": q.correct_answer,
                "explanation": q.explanation,
                "topic_tag": q.topic_tag,
            }
            for q in created_questions
        ],
        "meta": {"modelUsed": ai_res["model_used"], "latencyMs": ai_res["latency_ms"]},
    }


@router.get("/quizzes/attempts/{attempt_id}")
def get_quiz_attempt(attempt_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.execute(
        select(QuizAttempt, Quiz.title, Quiz.subject, Quiz.chapter, Quiz.difficulty)
        .join(Quiz, Quiz.id == QuizAttempt.quiz_id)
        .where(QuizAttempt.id == attempt_id, QuizAttempt.user_id == user.id)
    ).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz attempt not found.")
    attempt, q_title, subj, chap, diff = row

    ans_rows = db.execute(
        select(Answer, Question)
        .join(Question, Question.id == Answer.question_id)
        .where(Answer.attempt_id == attempt_id)
        .order_by(Answer.id.asc())
    ).all()
    return {
        "attempt": {
            "id": attempt.id,
            "quiz_id": attempt.quiz_id,
            "quiz_title": q_title,
            "subject": subj,
            "chapter": chap,
            "difficulty": diff,
            "score_pct": attempt.score_pct,
            "correct_count": attempt.correct_count,
            "total_questions": attempt.total_questions,
            "completed_at": attempt.completed_at.isoformat(),
        },
        "results": [
            {
                "questionId": q.id,
                "prompt": q.prompt,
                "questionType": q.question_type,
                "userAnswer": a.user_answer,
                "correctAnswer": q.correct_answer,
                "isCorrect": a.is_correct,
                "explanation": q.explanation,
                "topicTag": q.topic_tag,
            }
            for a, q in ans_rows
        ],
    }


@router.get("/quizzes/{quiz_id}")
def get_quiz(quiz_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
    quiz = db.scalar(
        select(Quiz).where(Quiz.id == quiz_id, or_(Quiz.user_id == user.id, Quiz.course_id.in_(enrolled_ids)))
    )
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found.")
    questions = db.scalars(select(Question).where(Question.quiz_id == quiz.id)).all()
    return {
        "quiz": {
            "id": quiz.id,
            "title": quiz.title,
            "subject": quiz.subject,
            "chapter": quiz.chapter,
            "difficulty": quiz.difficulty,
            "time_limit_mins": quiz.time_limit_mins,
            "created_at": quiz.created_at.isoformat(),
        },
        "questions": [
            {
                "id": q.id,
                "quiz_id": q.quiz_id,
                "question_type": q.question_type,
                "prompt": q.prompt,
                "options_json": json.dumps(q.options_json),
                "correct_answer": q.correct_answer,
                "explanation": q.explanation,
                "topic_tag": q.topic_tag,
            }
            for q in questions
        ],
    }


@router.post("/quizzes/{quiz_id}/submit")
def submit_quiz(
    quiz_id: int, payload: QuizSubmitRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
    quiz = db.scalar(
        select(Quiz).where(Quiz.id == quiz_id, or_(Quiz.user_id == user.id, Quiz.course_id.in_(enrolled_ids)))
    )
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found.")
    questions = db.scalars(select(Question).where(Question.quiz_id == quiz_id)).all()
    if not questions:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Quiz has no questions.")

    correct_count = 0
    graded = []
    for q in questions:
        user_ans = str(payload.answers.get(str(q.id), "")).strip()
        if q.question_type in {"mcq", "true_false"}:
            is_correct = user_ans.lower() == q.correct_answer.strip().lower()
        else:
            ref_words = [w for w in re.sub(r"[^a-z0-9\s]", " ", q.correct_answer.lower()).split() if len(w) > 3]
            ans_lower = user_ans.lower()
            matched = sum(1 for w in ref_words if w in ans_lower)
            is_correct = len(user_ans) > 8 and (
                len(ref_words) == 0 or matched / min(len(ref_words), 6) >= 0.4
            )
        if is_correct:
            correct_count += 1
        graded.append(
            {
                "questionId": q.id,
                "prompt": q.prompt,
                "userAnswer": user_ans or "(No answer)",
                "correctAnswer": q.correct_answer,
                "isCorrect": is_correct,
                "explanation": q.explanation,
                "topicTag": q.topic_tag,
            }
        )

    score_pct = round((correct_count / len(questions)) * 100)
    attempt = QuizAttempt(
        quiz_id=quiz_id,
        user_id=user.id,
        score_pct=score_pct,
        correct_count=correct_count,
        total_questions=len(questions),
        duration_seconds=payload.durationSeconds,
    )
    db.add(attempt)
    db.flush()
    for d in graded:
        db.add(
            Answer(
                attempt_id=attempt.id,
                question_id=d["questionId"],
                user_answer=d["userAnswer"],
                is_correct=d["isCorrect"],
                feedback="Correct." if d["isCorrect"] else d["explanation"],
            )
        )
    db.commit()
    log_audit(db, user.id, "QUIZ_SUBMITTED", "quiz_attempt", str(attempt.id), {"quizId": quiz_id, "scorePct": score_pct})
    return {
        "attemptId": attempt.id,
        "scorePct": score_pct,
        "correctCount": correct_count,
        "totalQuestions": len(questions),
        "results": graded,
    }


# 6. SMART FLASHCARDS
@router.get("/flashcards")
def list_flashcards(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cards = db.scalars(
        select(Flashcard).where(Flashcard.user_id == user.id).order_by(Flashcard.next_review_at.asc(), desc(Flashcard.id))
    ).all()
    return {"flashcards": [_flashcard_dict(c) for c in cards]}


@router.post("/flashcards/generate", status_code=status.HTTP_201_CREATED)
def generate_flashcards(
    payload: FlashcardGenerateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    enrolled_ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
    doc = db.scalar(
        select(Document).where(
            Document.id == payload.documentId,
            or_(Document.user_id == user.id, Document.course_id.in_(enrolled_ids)),
            Document.processing_status == "completed",
        )
    )
    if not doc or not doc.extracted_text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select a completed accessible document first.")

    try:
        ai_res = generate_flashcards_from_text(db, user.id, doc.subject, doc.extracted_text, payload.count)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    for item in ai_res["data"]:
        db.add(Flashcard(user_id=user.id, document_id=doc.id, subject=doc.subject, question=item["question"], answer=item["answer"]))
    db.commit()
    log_audit(db, user.id, "FLASHCARDS_GENERATED", "flashcard", str(doc.id), {"count": len(ai_res["data"])})
    cards = db.scalars(select(Flashcard).where(Flashcard.user_id == user.id).order_by(desc(Flashcard.id))).all()
    return {"flashcards": [_flashcard_dict(c) for c in cards]}


@router.post("/flashcards", status_code=status.HTTP_201_CREATED)
def create_flashcard(payload: FlashcardCreateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    card = Flashcard(
        user_id=user.id,
        subject=payload.subject.strip() or "General",
        question=payload.question.strip(),
        answer=payload.answer.strip(),
    )
    db.add(card)
    db.commit()
    db.refresh(card)
    return {"flashcard": _flashcard_dict(card)}


@router.patch("/flashcards/{card_id}/favorite")
def toggle_flashcard_favorite(card_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    card = db.scalar(select(Flashcard).where(Flashcard.id == card_id, Flashcard.user_id == user.id))
    if not card:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Flashcard not found.")
    card.is_favorite = not card.is_favorite
    db.commit()
    db.refresh(card)
    return {"flashcard": _flashcard_dict(card)}


@router.post("/flashcards/{card_id}/review")
def review_flashcard(
    card_id: int, payload: FlashcardReviewRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    card = db.scalar(select(Flashcard).where(Flashcard.id == card_id, Flashcard.user_id == user.id))
    if not card:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Flashcard not found.")

    q = payload.quality
    reps = card.repetitions
    interval = card.interval_days
    ease = card.ease_factor
    if q < 3:
        reps = 0
        interval = 1
    else:
        if reps == 0:
            interval = 1
        elif reps == 1:
            interval = 6
        else:
            interval = round(interval * ease)
        reps += 1
    ease = max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
    is_correct = q >= 3

    card.ease_factor = ease
    card.interval_days = interval
    card.repetitions = reps
    card.correct_count += 1 if is_correct else 0
    card.incorrect_count += 0 if is_correct else 1
    card.next_review_at = datetime.now(timezone.utc) + timedelta(days=interval)
    db.commit()
    db.refresh(card)
    return {"flashcard": _flashcard_dict(card)}


@router.delete("/flashcards/{card_id}")
def delete_flashcard(card_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    card = db.scalar(select(Flashcard).where(Flashcard.id == card_id, Flashcard.user_id == user.id))
    if not card:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Flashcard not found.")
    db.delete(card)
    db.commit()
    return {"ok": True}


# 7. AI STUDY PLANNER
@router.get("/planner")
def get_planner(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    plans = db.scalars(select(StudyPlan).where(StudyPlan.user_id == user.id).order_by(StudyPlan.exam_date.asc())).all()
    tasks = db.scalars(
        select(StudyTask).where(StudyTask.user_id == user.id).order_by(StudyTask.scheduled_date.asc(), desc(StudyTask.id))
    ).all()
    return {
        "plans": [
            {
                "id": p.id,
                "subject": p.subject,
                "exam_date": p.exam_date.isoformat(),
                "daily_target_mins": p.daily_target_mins,
                "ai_strategy_summary": p.ai_strategy_summary,
            }
            for p in plans
        ],
        "tasks": [_task_dict(t) for t in tasks],
    }


@router.post("/planner/plans", status_code=status.HTTP_201_CREATED)
def create_plan(payload: StudyPlanRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    plan = StudyPlan(
        user_id=user.id,
        subject=payload.subject.strip(),
        exam_date=date.fromisoformat(payload.examDate.strip()),
        daily_target_mins=payload.dailyTargetMins,
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return {
        "plan": {
            "id": plan.id,
            "subject": plan.subject,
            "exam_date": plan.exam_date.isoformat(),
            "daily_target_mins": plan.daily_target_mins,
            "ai_strategy_summary": plan.ai_strategy_summary,
        }
    }


@router.post("/planner/ai-generate", status_code=status.HTTP_201_CREATED)
def generate_study_plan(payload: StudyPlanRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    weakness = compute_weakness_and_adaptive_profile(db, user.id)
    weak_topics = [t["topic"] for t in weakness["frequentlyMissedTopics"]]
    try:
        ai_res = generate_ai_study_plan(
            db, user.id, payload.subject.strip(), payload.examDate.strip(), payload.dailyTargetMins, weak_topics
        )
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    plan = StudyPlan(
        user_id=user.id,
        subject=payload.subject.strip(),
        exam_date=date.fromisoformat(payload.examDate.strip()),
        daily_target_mins=payload.dailyTargetMins,
        ai_strategy_summary=ai_res["data"]["strategySummary"],
    )
    db.add(plan)
    db.flush()

    created_tasks = []
    for t in ai_res["data"]["tasks"]:
        task = StudyTask(
            plan_id=plan.id,
            user_id=user.id,
            subject=payload.subject.strip(),
            title=t["title"],
            scheduled_date=date.fromisoformat(t["scheduledDate"]),
            duration_mins=t["durationMins"],
            priority=t["priority"],
        )
        db.add(task)
        created_tasks.append(task)
    db.commit()
    log_audit(db, user.id, "STUDY_PLAN_GENERATED", "study_plan", str(plan.id))
    return {
        "plan": {
            "id": plan.id,
            "subject": plan.subject,
            "exam_date": plan.exam_date.isoformat(),
            "daily_target_mins": plan.daily_target_mins,
            "ai_strategy_summary": plan.ai_strategy_summary,
        },
        "tasks": [_task_dict(t) for t in created_tasks],
    }


@router.post("/planner/tasks", status_code=status.HTTP_201_CREATED)
def create_task(payload: StudyTaskCreateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = StudyTask(
        user_id=user.id,
        subject=payload.subject.strip() or "General",
        title=payload.title.strip(),
        scheduled_date=date.fromisoformat(payload.scheduledDate.strip()),
        duration_mins=payload.durationMins,
        priority=payload.priority,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return {"task": _task_dict(task)}


@router.patch("/planner/tasks/{task_id}")
def update_task(
    task_id: int, payload: StudyTaskUpdateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    task = db.scalar(select(StudyTask).where(StudyTask.id == task_id, StudyTask.user_id == user.id))
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    if payload.isCompleted is not None:
        task.is_completed = payload.isCompleted
    if payload.title and payload.title.strip():
        task.title = payload.title.strip()
    if payload.scheduledDate:
        task.scheduled_date = date.fromisoformat(payload.scheduledDate)
    if payload.reminderEnabled is not None:
        task.reminder_enabled = payload.reminderEnabled
    db.commit()
    db.refresh(task)
    return {"task": _task_dict(task)}


@router.delete("/planner/tasks/{task_id}")
def delete_task(task_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = db.scalar(select(StudyTask).where(StudyTask.id == task_id, StudyTask.user_id == user.id))
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    db.delete(task)
    db.commit()
    return {"ok": True}


# 8. WEAKNESS DETECTION & ADAPTIVE ANALYTICS
@router.get("/analytics")
def get_analytics(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    report = compute_weakness_and_adaptive_profile(db, user.id)
    total = db.scalar(select(func.count(Flashcard.id)).where(Flashcard.user_id == user.id)) or 0
    correct = db.scalar(select(func.coalesce(func.sum(Flashcard.correct_count), 0)).where(Flashcard.user_id == user.id)) or 0
    incorrect = db.scalar(select(func.coalesce(func.sum(Flashcard.incorrect_count), 0)).where(Flashcard.user_id == user.id)) or 0
    return {"report": report, "flashcardStats": {"total": total, "correct": correct, "incorrect": incorrect}}


# 9. NOTIFICATIONS
@router.get("/notifications")
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    notifs = db.scalars(
        select(Notification).where(Notification.user_id == user.id).order_by(desc(Notification.id)).limit(20)
    ).all()
    return {
        "notifications": [
            {
                "id": n.id,
                "title": n.title,
                "body": n.body,
                "category": n.category,
                "is_read": 1 if n.is_read else 0,
                "created_at": n.created_at.isoformat(),
            }
            for n in notifs
        ]
    }


@router.patch("/notifications/{notif_id}/read")
def mark_notification_read(notif_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    notif = db.scalar(select(Notification).where(Notification.id == notif_id, Notification.user_id == user.id))
    if not notif:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    notif.is_read = True
    db.commit()
    return {"ok": True}


# 10. LEARNING COMMUNITY
@router.get("/community/posts")
def list_community_posts(
    subject: str = Query(default=""), user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    stmt = select(DiscussionPost, User.full_name, User.role).join(User, User.id == DiscussionPost.user_id)
    if subject.strip() and subject.strip() != "All Subjects":
        stmt = stmt.where(DiscussionPost.subject == subject.strip())
    rows = db.execute(stmt.order_by(desc(DiscussionPost.id))).all()
    liked_post_ids = set(
        db.scalars(select(DiscussionLike.post_id).where(DiscussionLike.user_id == user.id)).all()
    )

    posts = []
    for post, author_name, author_role in rows:
        comment_rows = db.execute(
            select(DiscussionComment, User.full_name, User.role)
            .join(User, User.id == DiscussionComment.user_id)
            .where(DiscussionComment.post_id == post.id)
            .order_by(DiscussionComment.id.asc())
        ).all()
        posts.append(
            {
                "id": post.id,
                "subject": post.subject,
                "title": post.title,
                "body": post.body,
                "resource_link": post.resource_link,
                "likes_count": post.likes_count,
                "liked_by_me": post.id in liked_post_ids,
                "author_name": author_name,
                "author_role": author_role,
                "created_at": post.created_at.isoformat(),
                "comments": [
                    {
                        "id": c.id,
                        "body": c.body,
                        "author_name": c_name,
                        "author_role": c_role,
                        "created_at": c.created_at.isoformat(),
                    }
                    for c, c_name, c_role in comment_rows
                ],
            }
        )
    return {"posts": posts}


@router.post("/community/posts", status_code=status.HTTP_201_CREATED)
def create_community_post(
    payload: CommunityPostCreateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    link = (payload.resourceLink or "").strip()
    if link and not re.match(r"^https?://", link, re.IGNORECASE):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resource link must start with http:// or https://")

    post = DiscussionPost(
        user_id=user.id,
        subject=payload.subject.strip() or "General",
        title=payload.title.strip(),
        body=payload.body.strip(),
        resource_link=link,
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    log_audit(db, user.id, "COMMUNITY_POST_CREATED", "discussion_post", str(post.id))
    return {"id": post.id}


@router.post("/community/posts/{post_id}/comments", status_code=status.HTTP_201_CREATED)
def create_community_comment(
    post_id: int,
    payload: CommunityCommentCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    post = db.get(DiscussionPost, post_id)
    if not post:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Discussion post not found.")
    comment = DiscussionComment(post_id=post_id, user_id=user.id, body=payload.body.strip())
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return {"comment": {"id": comment.id, "post_id": comment.post_id, "body": comment.body}}


@router.post("/community/posts/{post_id}/like")
def like_community_post(post_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    post = db.get(DiscussionPost, post_id)
    if not post:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Discussion post not found.")
    existing_like = db.get(DiscussionLike, (post_id, user.id))
    if existing_like:
        db.delete(existing_like)
        post.likes_count = max(0, post.likes_count - 1)
        liked_by_me = False
    else:
        db.add(DiscussionLike(post_id=post_id, user_id=user.id))
        post.likes_count += 1
        liked_by_me = True
    db.commit()
    db.refresh(post)
    return {"post": {"id": post.id, "likes_count": post.likes_count, "liked_by_me": liked_by_me}}


@router.post("/community/posts/{post_id}/report")
def report_community_post(
    post_id: int, payload: CommunityReportRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    post = db.get(DiscussionPost, post_id)
    if not post:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Discussion post not found.")
    post.is_reported = True
    db.add(
        ContentReport(
            post_id=post_id,
            reporter_id=user.id,
            reason=(payload.reason or "Inappropriate or off-topic content").strip(),
        )
    )
    db.commit()
    log_audit(db, user.id, "CONTENT_REPORTED", "discussion_post", str(post_id))
    return {"message": "Report submitted for administrator moderation."}


# 11. SUBSCRIPTION & PAYMENT ARCHITECTURE
@router.get("/subscription")
def get_subscription(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sub = db.scalar(select(Subscription).where(Subscription.user_id == user.id))
    payments = db.scalars(select(Payment).where(Payment.user_id == user.id).order_by(desc(Payment.id))).all()
    return {
        "subscription": {
            "plan_tier": sub.plan_tier if sub else "free",
            "status": sub.status if sub else "active",
            "doc_limit": sub.doc_limit if sub else 10,
            "ai_daily_limit": sub.ai_daily_limit if sub else 30,
        },
        "payments": [
            {
                "id": p.id,
                "plan_tier": p.plan_tier,
                "amount_cents": p.amount_cents,
                "currency": p.currency,
                "gateway_status": p.gateway_status,
                "created_at": p.created_at.isoformat(),
            }
            for p in payments
        ],
        "gatewayConfigured": bool(settings.STRIPE_SECRET_KEY),
    }


@router.post("/subscription/upgrade")
def upgrade_subscription(
    payload: SubscriptionUpgradeRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    sub = db.scalar(select(Subscription).where(Subscription.user_id == user.id))
    if not sub:
        sub = Subscription(user_id=user.id, plan_tier="free", status="active", doc_limit=10, ai_daily_limit=30)
        db.add(sub)

    if payload.planTier == "free":
        sub.plan_tier = "free"
        sub.doc_limit = 10
        sub.ai_daily_limit = 30
        db.commit()
        return {"message": "Switched to Free Plan.", "activated": True}

    amount_cents = 1200 if payload.planTier == "premium" else 4900
    if not settings.STRIPE_SECRET_KEY:
        db.add(
            Payment(
                user_id=user.id,
                plan_tier=payload.planTier,
                amount_cents=amount_cents,
                currency="USD",
                gateway_status="configuration_required",
                gateway_reference="STRIPE_SECRET_KEY_MISSING",
            )
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=(
                "Live payment processing requires a configured payment gateway credential "
                "(STRIPE_SECRET_KEY in environment secrets). Your checkout intent has been logged "
                "without simulating a real charge."
            ),
        )

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Payment gateway secret detected. Connect your webhook/checkout session URL to finalize live billing.",
    )
