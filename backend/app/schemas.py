from typing import Literal
from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    fullName: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role: Literal["student", "teacher"] = "student"
    institution: str | None = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    resetCode: str = Field(min_length=4)
    newPassword: str = Field(min_length=8, max_length=128)


class ProfileUpdateRequest(BaseModel):
    fullName: str | None = None
    institution: str | None = None
    academicLevel: str | None = None
    dailyStudyTargetMins: int | None = Field(default=None, ge=15, le=720)
    preferredLanguage: str | None = None
    bio: str | None = None
    currentPassword: str | None = None
    newPassword: str | None = None


class ContactRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    subject: str | None = "General Inquiry"
    message: str = Field(min_length=10, max_length=4000)


class DocumentUpdateRequest(BaseModel):
    title: str | None = None
    subject: str | None = None


class EnrollCourseRequest(BaseModel):
    enrollmentCode: str = Field(min_length=2, max_length=64)


class AssignmentSubmitRequest(BaseModel):
    submissionText: str = Field(min_length=5, max_length=20000)


class ConversationCreateRequest(BaseModel):
    title: str | None = None
    documentId: int | None = None
    subject: str | None = "All Subjects"


class AssistantAskRequest(BaseModel):
    conversationId: int | None = None
    question: str = Field(min_length=2, max_length=4000)
    mode: Literal["standard", "simple", "step_by_step", "examples", "summarize", "urdu"] = "standard"
    documentId: int | None = None
    subject: str | None = None


class NoteGenerateRequest(BaseModel):
    documentId: int
    summaryMode: Literal["short", "detailed", "exam"] = "detailed"


class NoteUpdateRequest(BaseModel):
    title: str | None = None
    contentMarkdown: str | None = None


class QuizGenerateRequest(BaseModel):
    documentId: int
    subject: str | None = None
    chapter: str | None = None
    difficulty: Literal["Easy", "Medium", "Hard"] = "Medium"
    questionCount: int = Field(default=5, ge=2, le=15)
    questionTypes: list[Literal["mcq", "true_false", "short", "long"]] = ["mcq", "true_false"]
    timeLimitMins: int = Field(default=10, ge=2, le=120)


class QuizSubmitRequest(BaseModel):
    answers: dict[str, str] = {}
    durationSeconds: int = Field(default=0, ge=0)


class FlashcardGenerateRequest(BaseModel):
    documentId: int
    count: int = Field(default=6, ge=2, le=15)


class FlashcardCreateRequest(BaseModel):
    subject: str = "General"
    question: str = Field(min_length=2)
    answer: str = Field(min_length=1)


class FlashcardReviewRequest(BaseModel):
    quality: int = Field(default=3, ge=1, le=5)


class StudyPlanRequest(BaseModel):
    subject: str = Field(min_length=1)
    examDate: str = Field(min_length=8)
    dailyTargetMins: int = Field(default=90, ge=20, le=480)


class StudyTaskCreateRequest(BaseModel):
    subject: str = "General"
    title: str = Field(min_length=1)
    scheduledDate: str = Field(min_length=8)
    durationMins: int = Field(default=45, ge=5, le=480)
    priority: str = "Medium"


class StudyTaskUpdateRequest(BaseModel):
    isCompleted: bool | None = None
    title: str | None = None
    scheduledDate: str | None = None
    reminderEnabled: bool | None = None


class CommunityPostCreateRequest(BaseModel):
    subject: str = "General"
    title: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=2, max_length=5000)
    resourceLink: str | None = ""


class CommunityCommentCreateRequest(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class CommunityReportRequest(BaseModel):
    reason: str | None = "Inappropriate or off-topic content"


class SubscriptionUpgradeRequest(BaseModel):
    planTier: Literal["free", "premium", "institution"]


class TeacherCourseCreateRequest(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    title: str = Field(min_length=2, max_length=200)
    subject: str = Field(min_length=2, max_length=120)
    description: str = ""


class TeacherAssignmentCreateRequest(BaseModel):
    courseId: int
    title: str = Field(min_length=2, max_length=200)
    description: str = ""
    dueDate: str = Field(min_length=8)
    maxScore: int = Field(default=100, ge=1, le=1000)


class TeacherQuizAssignRequest(BaseModel):
    courseId: int
    title: str = Field(min_length=2, max_length=200)
    chapter: str | None = None
    difficulty: Literal["Easy", "Medium", "Hard"] = "Medium"
    timeLimitMins: int = Field(default=15, ge=2, le=120)


class TeacherGradeRequest(BaseModel):
    score: int = Field(ge=0)
    feedback: str = ""


class AdminUserUpdateRequest(BaseModel):
    isActive: bool | None = None
    role: Literal["student", "teacher", "admin"] | None = None


class AdminModerationRequest(BaseModel):
    action: Literal["dismiss", "remove_post"]


class AdminSettingsRequest(BaseModel):
    primaryAiModel: str | None = None
    fallbackAiModel: str | None = None
    maxUploadMb: str | None = None
    rateLimitRpm: str | None = None
