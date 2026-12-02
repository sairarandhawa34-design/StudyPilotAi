# StudyPilot AI — FastAPI + PostgreSQL + pgvector Backend

Complete Python FastAPI backend matching the StudyPilot AI frontend REST contract (`/api/*`), backed by PostgreSQL with `pgvector` embeddings, `scrypt` password hashing, HMAC-SHA256 Bearer tokens with server-side token revocation, role-based access control (`student`, `teacher`, `admin`), disk document storage with path-traversal confinement, and self-healing Gemini AI RAG orchestration.

## Local or Production Execution

1. Provision PostgreSQL 15+ with the `vector` extension (`pgvector`) and apply `/database/postgres_pgvector_schema.sql` (or let SQLAlchemy create tables on startup).
2. Configure environment variables:
   ```bash
   export DATABASE_URL="postgresql+psycopg://studypilot:secret@localhost:5432/studypilot"
   export SESSION_SECRET="replace-with-a-random-32-byte-secret"
   export GEMINI_API_KEY="your-gemini-api-key"
   export UPLOAD_DIR="./data/uploads"
   ```
3. Install dependencies and start Uvicorn:
   ```bash
   cd backend
   pip install -r requirements.txt
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```
