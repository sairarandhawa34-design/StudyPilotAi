from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import settings
from .database import init_database
from .routers import auth, student, teacher_admin


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_database()
    yield


app = FastAPI(
    title="StudyPilot AI API",
    description="AI-powered educational SaaS platform backend built with FastAPI, SQLAlchemy, and PostgreSQL + pgvector.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"error": str(exc.detail)})


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "backend": "fastapi",
        "geminiConfigured": bool(settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "MY_GEMINI_API_KEY"),
        "paymentConfigured": bool(settings.STRIPE_SECRET_KEY),
    }


app.include_router(auth.router)
app.include_router(student.router)
app.include_router(teacher_admin.router)
