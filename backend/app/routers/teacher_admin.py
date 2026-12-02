import re
import secrets
from datetime import date
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import case, desc, func, select
from sqlalchemy.orm import Session

from ..auth import log_audit, require_role
from ..config import settings
from ..database import get_db
from ..models import (
    AiTelemetry,
    Assignment,
    AssignmentSubmission,
    AuditLog,
    ContentReport,
    Course,
    DiscussionPost,
    Document,
    Enrollment,
    Payment,
    PlatformSetting,
    Question,
    Quiz,
    QuizAttempt,
    Subscription,
    User,
)
from ..schemas import (
    AdminModerationRequest,
    AdminSettingsRequest,
    AdminUserUpdateRequest,
    TeacherAssignmentCreateRequest,
    TeacherCourseCreateRequest,
    TeacherGradeRequest,
    TeacherQuizAssignRequest,
)
from ..storage import delete_stored_file, process_uploaded_document, save_uploaded_file

router = APIRouter(prefix="/api", tags=["teacher-admin"])


@router.get("/teacher/overview")
def teacher_overview(user: User = Depends(require_role("teacher")), db: Session = Depends(get_db)):
    courses_rows = db.scalars(select(Course).where(Course.teacher_id == user.id).order_by(desc(Course.id))).all()
    courses = []
    for c in courses_rows:
        student_count = db.scalar(select(func.count(Enrollment.id)).where(Enrollment.course_id == c.id)) or 0
        courses.append(
            {
                "id": c.id,
                "code": c.code,
                "title": c.title,
                "subject": c.subject,
                "description": c.description,
                "enrollment_code": c.enrollment_code,
                "student_count": student_count,
            }
        )

    asg_rows = db.execute(
        select(Assignment, Course.code.label("course_code"), Course.title.label("course_title"))
        .join(Course, Course.id == Assignment.course_id)
        .where(Assignment.teacher_id == user.id)
        .order_by(desc(Assignment.id))
    ).all()
    assignments = []
    for a, c_code, c_title in asg_rows:
        sub_count = db.scalar(
            select(func.count(AssignmentSubmission.id)).where(AssignmentSubmission.assignment_id == a.id)
        ) or 0
        assignments.append(
            {
                "id": a.id,
                "course_code": c_code,
                "course_title": c_title,
                "title": a.title,
                "description": a.description,
                "due_date": a.due_date.isoformat(),
                "max_score": a.max_score,
                "submission_count": sub_count,
            }
        )

    sub_rows = db.execute(
        select(
            AssignmentSubmission,
            Assignment.title.label("assignment_title"),
            Assignment.max_score,
            User.full_name.label("student_name"),
            Course.code.label("course_code"),
        )
        .join(Assignment, Assignment.id == AssignmentSubmission.assignment_id)
        .join(Course, Course.id == Assignment.course_id)
        .join(User, User.id == AssignmentSubmission.student_id)
        .where(Assignment.teacher_id == user.id)
        .order_by(desc(AssignmentSubmission.id))
    ).all()
    submissions = [
        {
            "id": s.id,
            "assignment_title": a_title,
            "max_score": max_score,
            "student_name": st_name,
            "course_code": c_code,
            "submission_text": s.submission_text,
            "score": s.score,
            "teacher_feedback": s.teacher_feedback,
        }
        for s, a_title, max_score, st_name, c_code in sub_rows
    ]

    enrolled_rows = db.execute(
        select(User.id, User.full_name, User.email, Course.code, Course.title, Enrollment.progress_pct)
        .join(Enrollment, Enrollment.student_id == User.id)
        .join(Course, Course.id == Enrollment.course_id)
        .where(Course.teacher_id == user.id)
        .order_by(User.full_name.asc())
    ).all()
    students = []
    for st_id, full_name, email, c_code, c_title, prog in enrolled_rows:
        avg_score = db.scalar(select(func.avg(QuizAttempt.score_pct)).where(QuizAttempt.user_id == st_id)) or 0
        students.append(
            {
                "id": st_id,
                "full_name": full_name,
                "email": email,
                "course_code": c_code,
                "course_title": c_title,
                "progress_pct": prog,
                "avg_quiz_score": round(avg_score),
            }
        )

    mat_rows = db.execute(
        select(Document, Course.code.label("course_code"))
        .outerjoin(Course, Course.id == Document.course_id)
        .where(Document.user_id == user.id)
        .order_by(desc(Document.id))
    ).all()
    materials = [
        {
            "id": d.id,
            "title": d.title,
            "original_filename": d.original_filename,
            "file_type": d.file_type,
            "subject": d.subject,
            "processing_status": d.processing_status,
            "has_file": bool(d.storage_path),
            "course_code": c_code or d.subject,
            "created_at": d.created_at.isoformat(),
        }
        for d, c_code in mat_rows
    ]

    return {
        "courses": courses,
        "assignments": assignments,
        "submissions": submissions,
        "students": students,
        "materials": materials,
    }


@router.post("/teacher/courses", status_code=status.HTTP_201_CREATED)
def create_course(
    payload: TeacherCourseCreateRequest,
    user: User = Depends(require_role("teacher")),
    db: Session = Depends(get_db),
):
    code_clean = payload.code.strip().upper()
    enroll_code = f"{re.sub(r'[^A-Z0-9]', '', code_clean)}-{secrets.token_hex(2).upper()}"
    course = Course(
        teacher_id=user.id,
        code=code_clean,
        title=payload.title.strip(),
        subject=payload.subject.strip(),
        description=payload.description.strip(),
        enrollment_code=enroll_code,
    )
    db.add(course)
    db.commit()
    db.refresh(course)
    log_audit(db, user.id, "COURSE_CREATED", "course", str(course.id))
    return {
        "course": {
            "id": course.id,
            "code": course.code,
            "title": course.title,
            "subject": course.subject,
            "description": course.description,
            "enrollment_code": course.enrollment_code,
        }
    }


@router.post("/teacher/courses/{course_id}/upload", status_code=status.HTTP_201_CREATED)
async def upload_course_material(
    course_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title: str = Form(default=""),
    user: User = Depends(require_role("teacher")),
    db: Session = Depends(get_db),
):
    course = db.scalar(select(Course).where(Course.id == course_id, Course.teacher_id == user.id))
    if not course:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to upload materials to this course.",
        )

    filename = file.filename or "lecture.pdf"
    ext = Path(filename).suffix.lower().lstrip(".")
    if ext not in {"pdf", "docx", "txt", "md"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only PDF, DOCX, TXT, or MD files are allowed.")

    content = await file.read()
    if len(content) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File exceeds 15 MB limit.")

    storage_path = save_uploaded_file(content, filename)
    doc_title = title.strip() or Path(filename).stem

    doc = Document(
        user_id=user.id,
        course_id=course.id,
        title=doc_title,
        original_filename=filename,
        storage_path=storage_path,
        file_type=ext,
        file_size_bytes=len(content),
        subject=course.subject,
        processing_status="uploading",
    )
    try:
        db.add(doc)
        db.commit()
        db.refresh(doc)
    except Exception:
        delete_stored_file(storage_path)
        raise

    background_tasks.add_task(process_uploaded_document, doc.id, content, ext)
    log_audit(db, user.id, "TEACHER_LECTURE_UPLOADED", "document", str(doc.id), {"courseId": course_id})
    return {
        "document": {
            "id": doc.id,
            "title": doc.title,
            "original_filename": doc.original_filename,
            "file_type": doc.file_type,
            "subject": doc.subject,
            "processing_status": doc.processing_status,
            "has_file": True,
            "created_at": doc.created_at.isoformat(),
        }
    }


@router.post("/teacher/assignments", status_code=status.HTTP_201_CREATED)
def create_assignment(
    payload: TeacherAssignmentCreateRequest,
    user: User = Depends(require_role("teacher")),
    db: Session = Depends(get_db),
):
    course = db.scalar(select(Course).where(Course.id == payload.courseId, Course.teacher_id == user.id))
    if not course:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to create assignments for this course.",
        )

    asg = Assignment(
        course_id=course.id,
        teacher_id=user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        due_date=date.fromisoformat(payload.dueDate.strip()),
        max_score=payload.maxScore,
    )
    db.add(asg)
    db.commit()
    db.refresh(asg)
    return {
        "assignment": {
            "id": asg.id,
            "course_id": asg.course_id,
            "title": asg.title,
            "due_date": asg.due_date.isoformat(),
            "max_score": asg.max_score,
        }
    }


@router.post("/teacher/quizzes/assign", status_code=status.HTTP_201_CREATED)
def assign_course_quiz(
    payload: TeacherQuizAssignRequest,
    user: User = Depends(require_role("teacher")),
    db: Session = Depends(get_db),
):
    course = db.scalar(select(Course).where(Course.id == payload.courseId, Course.teacher_id == user.id))
    if not course:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to assign quizzes to this course.",
        )

    chapter = (payload.chapter or payload.title).strip()
    quiz = Quiz(
        user_id=user.id,
        course_id=course.id,
        title=payload.title.strip(),
        subject=course.subject,
        chapter=chapter,
        difficulty=payload.difficulty,
        time_limit_mins=payload.timeLimitMins,
        is_assigned=True,
    )
    db.add(quiz)
    db.flush()
    db.add(
        Question(
            quiz_id=quiz.id,
            question_type="mcq",
            prompt=f"Core concept check for {chapter}: Which practice ensures reliable mastery before exams?",
            options_json=[
                "Reviewing primary lecture derivations",
                "Skipping definitions",
                "Guessing without examples",
                "Ignoring edge cases",
            ],
            correct_answer="Reviewing primary lecture derivations",
            explanation="Assigned diagnostic checkpoint created by your instructor.",
            topic_tag=chapter,
        )
    )
    db.commit()
    log_audit(db, user.id, "TEACHER_QUIZ_ASSIGNED", "quiz", str(quiz.id), {"courseId": course.id})
    return {"quiz": {"id": quiz.id, "title": quiz.title, "course_id": quiz.course_id}}


@router.patch("/teacher/submissions/{submission_id}/grade")
def grade_submission(
    submission_id: int,
    payload: TeacherGradeRequest,
    user: User = Depends(require_role("teacher")),
    db: Session = Depends(get_db),
):
    row = db.execute(
        select(AssignmentSubmission, Assignment.max_score)
        .join(Assignment, Assignment.id == AssignmentSubmission.assignment_id)
        .where(AssignmentSubmission.id == submission_id, Assignment.teacher_id == user.id)
    ).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to grade this submission.")
    sub, max_score = row
    if payload.score > max_score:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Score must be between 0 and {max_score}.")

    sub.score = payload.score
    sub.teacher_feedback = payload.feedback.strip()
    db.commit()
    log_audit(db, user.id, "ASSIGNMENT_GRADED", "submission", str(submission_id), {"score": payload.score})
    return {"ok": True, "score": payload.score}


# ========================
# ADMIN CONSOLE ROUTES
# ========================


@router.get("/admin/overview")
def admin_overview(_user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    total_users = db.scalar(select(func.count(User.id))) or 0
    total_students = db.scalar(select(func.count(User.id)).where(User.role == "student")) or 0
    total_teachers = db.scalar(select(func.count(User.id)).where(User.role == "teacher")) or 0
    active_users = db.scalar(select(func.count(User.id)).where(User.is_active.is_(True))) or 0
    uploaded_docs = db.scalar(select(func.count(Document.id))) or 0
    ai_requests = db.scalar(select(func.count(AiTelemetry.id))) or 0
    attempts = db.scalar(select(func.count(QuizAttempt.id))) or 0
    avg_score = round(db.scalar(select(func.avg(QuizAttempt.score_pct))) or 0)
    sub_rows = db.execute(select(Subscription.plan_tier, func.count(Subscription.id)).group_by(Subscription.plan_tier)).all()

    return {
        "stats": {
            "totalUsers": total_users,
            "totalStudents": total_students,
            "totalTeachers": total_teachers,
            "activeUsers": active_users,
            "uploadedDocs": uploaded_docs,
            "aiRequests": ai_requests,
        },
        "quizStats": {"attempts": attempts, "avg_score": avg_score},
        "subStats": [{"plan_tier": tier, "count": cnt} for tier, cnt in sub_rows],
    }


@router.get("/admin/users")
def admin_users(_user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(User, Subscription.plan_tier)
        .outerjoin(Subscription, Subscription.user_id == User.id)
        .order_by(desc(User.id))
    ).all()
    return {
        "users": [
            {
                "id": u.id,
                "email": u.email,
                "full_name": u.full_name,
                "role": u.role,
                "is_demo": u.is_demo,
                "is_active": 1 if u.is_active else 0,
                "plan_tier": plan_tier or "free",
                "created_at": u.created_at.isoformat(),
            }
            for u, plan_tier in rows
        ]
    }


@router.patch("/admin/users/{target_id}")
def admin_update_user(
    target_id: int,
    payload: AdminUserUpdateRequest,
    user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    if target_id == user.id and payload.isActive is False:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot deactivate your own administrator account.")
    if target_id == user.id and payload.role is not None and payload.role != "admin":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot change your own administrator role.")

    target = db.get(User, target_id)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if target.role == "admin" and target.is_active:
        removing_admin = payload.isActive is False or (payload.role is not None and payload.role != "admin")
        if removing_admin:
            active_admins = db.scalar(
                select(func.count(User.id)).where(User.role == "admin", User.is_active.is_(True))
            ) or 0
            if active_admins <= 1:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot deactivate or demote the last active administrator.",
                )

    if payload.isActive is not None:
        target.is_active = payload.isActive
    if payload.role is not None:
        target.role = payload.role
    db.commit()
    log_audit(db, user.id, "ADMIN_USER_UPDATED", "user", str(target_id), payload.model_dump())
    return {"ok": True}


@router.get("/admin/courses")
def admin_courses(_user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Course, User.full_name.label("teacher_name"))
        .join(User, User.id == Course.teacher_id)
        .order_by(desc(Course.id))
    ).all()
    courses = []
    for c, teacher_name in rows:
        student_count = db.scalar(select(func.count(Enrollment.id)).where(Enrollment.course_id == c.id)) or 0
        courses.append(
            {
                "id": c.id,
                "code": c.code,
                "title": c.title,
                "subject": c.subject,
                "teacher_name": teacher_name,
                "student_count": student_count,
            }
        )
    return {"courses": courses}


@router.delete("/admin/courses/{course_id}")
def admin_delete_course(
    course_id: int,
    user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")
    db.delete(course)
    db.commit()
    log_audit(db, user.id, "ADMIN_COURSE_DELETED", "course", str(course_id))
    return {"ok": True}


@router.get("/admin/moderation")
def admin_moderation(_user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(
            ContentReport,
            DiscussionPost.title.label("post_title"),
            DiscussionPost.body.label("post_body"),
            DiscussionPost.subject,
        )
        .join(DiscussionPost, DiscussionPost.id == ContentReport.post_id)
        .order_by(desc(ContentReport.id))
    ).all()
    reports = []
    for rep, p_title, p_body, subj in rows:
        reporter = db.get(User, rep.reporter_id)
        post = db.get(DiscussionPost, rep.post_id)
        author = db.get(User, post.user_id) if post else None
        reports.append(
            {
                "id": rep.id,
                "post_id": rep.post_id,
                "post_title": p_title,
                "post_body": p_body,
                "subject": subj,
                "reason": rep.reason,
                "status": rep.status,
                "reporter_name": reporter.full_name if reporter else "Member",
                "author_name": author.full_name if author else "Member",
            }
        )
    return {"reports": reports}


@router.patch("/admin/moderation/{report_id}")
def admin_resolve_moderation(
    report_id: int,
    payload: AdminModerationRequest,
    user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    report = db.get(ContentReport, report_id)
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")

    post = db.get(DiscussionPost, report.post_id)
    if payload.action == "remove_post":
        if post:
            db.delete(post)
    else:
        if post:
            post.is_reported = False
        report.status = "dismissed"
    db.commit()
    log_audit(db, user.id, "CONTENT_MODERATION_ACTION", "content_report", str(report_id), {"action": payload.action})
    return {"ok": True}


@router.get("/admin/subscriptions")
def admin_subscriptions(_user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    sub_rows = db.execute(
        select(Subscription, User.full_name, User.email, User.role)
        .join(User, User.id == Subscription.user_id)
        .order_by(desc(Subscription.id))
    ).all()
    pay_rows = db.execute(
        select(Payment, User.email)
        .join(User, User.id == Payment.user_id)
        .order_by(desc(Payment.id))
        .limit(30)
    ).all()
    return {
        "subscriptions": [
            {
                "user_id": s.user_id,
                "full_name": full_name,
                "email": email,
                "role": role,
                "plan_tier": s.plan_tier,
                "doc_limit": s.doc_limit,
                "ai_daily_limit": s.ai_daily_limit,
            }
            for s, full_name, email, role in sub_rows
        ],
        "payments": [
            {
                "id": p.id,
                "email": email,
                "plan_tier": p.plan_tier,
                "amount_cents": p.amount_cents,
                "gateway_status": p.gateway_status,
                "created_at": p.created_at.isoformat(),
            }
            for p, email in pay_rows
        ],
    }


@router.patch("/admin/subscriptions/{target_uid}")
def admin_update_subscription(
    target_uid: int,
    payload: dict[str, str],
    user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    plan_tier = payload.get("planTier", "")
    if plan_tier not in {"free", "premium", "institution"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid plan tier.")
    sub = db.scalar(select(Subscription).where(Subscription.user_id == target_uid))
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subscription record not found for user.")

    doc_limit, ai_limit = (250, 1000) if plan_tier == "institution" else ((50, 200) if plan_tier == "premium" else (10, 30))
    sub.plan_tier = plan_tier
    sub.doc_limit = doc_limit
    sub.ai_daily_limit = ai_limit
    db.commit()
    log_audit(db, user.id, "ADMIN_SUBSCRIPTION_UPDATED", "subscription", str(target_uid), {"planTier": plan_tier})
    return {"ok": True}


@router.get("/admin/monitoring")
def admin_monitoring(_user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    telemetry_rows = db.scalars(select(AiTelemetry).order_by(desc(AiTelemetry.id)).limit(40)).all()
    summary_row = db.execute(
        select(
            func.count(AiTelemetry.id).label("total_calls"),
            func.coalesce(func.sum(case((AiTelemetry.status.in_(["success", "retried_success"]), 1), else_=0)), 0).label("successful_calls"),
            func.coalesce(func.sum(case((AiTelemetry.fallback_used.is_(True), 1), else_=0)), 0).label("fallback_calls"),
            func.coalesce(func.sum(case((AiTelemetry.status.in_(["failed", "rate_limited"]), 1), else_=0)), 0).label("failed_calls"),
            func.coalesce(func.round(func.avg(AiTelemetry.latency_ms)), 0).label("avg_latency_ms"),
        )
    ).mappings().one()

    audit_rows = db.execute(
        select(AuditLog, User.email.label("user_email"))
        .outerjoin(User, User.id == AuditLog.user_id)
        .order_by(desc(AuditLog.id))
        .limit(40)
    ).all()
    settings_rows = db.scalars(select(PlatformSetting)).all()

    return {
        "telemetry": [
            {
                "id": t.id,
                "operation": t.operation,
                "model_used": t.model_used,
                "latency_ms": t.latency_ms,
                "retry_count": t.retry_count,
                "fallback_used": 1 if t.fallback_used else 0,
                "status": t.status,
                "error_message": t.error_message,
                "created_at": t.created_at.isoformat(),
            }
            for t in telemetry_rows
        ],
        "summary": dict(summary_row),
        "auditLogs": [
            {
                "id": a.id,
                "user_email": u_email,
                "action": a.action,
                "resource_type": a.resource_type,
                "created_at": a.created_at.isoformat(),
            }
            for a, u_email in audit_rows
        ],
        "settings": [{"key": s.key, "value": s.value} for s in settings_rows],
    }


@router.put("/admin/settings")
def admin_save_settings(
    payload: AdminSettingsRequest,
    user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    if payload.maxUploadMb is not None and payload.maxUploadMb != "":
        try:
            mb = int(payload.maxUploadMb)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Max upload MB must be an integer between 1 and 50.") from exc
        if mb < 1 or mb > 50:
            raise HTTPException(status_code=400, detail="Max upload MB must be an integer between 1 and 50.")
    if payload.rateLimitRpm is not None and payload.rateLimitRpm != "":
        try:
            rpm = int(payload.rateLimitRpm)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Rate limit RPM must be an integer between 20 and 1000.") from exc
        if rpm < 20 or rpm > 1000:
            raise HTTPException(status_code=400, detail="Rate limit RPM must be an integer between 20 and 1000.")

    pairs = {
        "primary_ai_model": payload.primaryAiModel,
        "fallback_ai_model": payload.fallbackAiModel,
        "max_upload_mb": payload.maxUploadMb,
        "rate_limit_rpm": payload.rateLimitRpm,
    }
    for key, val in pairs.items():
        if val:
            setting = db.get(PlatformSetting, key)
            if setting:
                setting.value = val
            else:
                db.add(PlatformSetting(key=key, value=val))
    db.commit()
    log_audit(db, user.id, "PLATFORM_SETTINGS_UPDATED", "settings", "global")
    return {"settings": [{"key": s.key, "value": s.value} for s in db.scalars(select(PlatformSetting)).all()]}
