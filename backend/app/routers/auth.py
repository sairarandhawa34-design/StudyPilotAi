import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from ..auth import (
    get_current_user,
    hash_password,
    log_audit,
    revoke_auth_token,
    sign_auth_token,
    verify_auth_token,
    verify_password,
)
from ..database import get_db
from ..models import ContactMessage, Notification, PasswordReset, Profile, Subscription, User
from ..schemas import (
    ContactRequest,
    ForgotPasswordRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    ResetPasswordRequest,
)

router = APIRouter(prefix="/api", tags=["auth"])


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "fullName": user.full_name,
        "role": user.role,
        "isDemo": user.is_demo,
    }


def _serialize_profile(p: Profile | None) -> dict | None:
    if not p:
        return None
    return {
        "user_id": p.user_id,
        "avatar_url": p.avatar_url,
        "institution": p.institution,
        "academic_level": p.academic_level,
        "daily_study_target_mins": p.daily_study_target_mins,
        "preferred_language": p.preferred_language,
        "bio": p.bio,
    }


def _serialize_subscription(s: Subscription | None) -> dict | None:
    if not s:
        return None
    return {
        "plan_tier": s.plan_tier,
        "status": s.status,
        "doc_limit": s.doc_limit,
        "ai_daily_limit": s.ai_daily_limit,
    }


@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()
    if db.scalar(select(User.id).where(User.email == normalized_email)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    safe_role = "teacher" if payload.role == "teacher" else "student"
    user = User(
        email=normalized_email,
        password_hash=hash_password(payload.password),
        full_name=payload.fullName.strip(),
        role=safe_role,
        is_demo=False,
        is_active=True,
    )
    db.add(user)
    db.flush()

    db.add(Profile(user_id=user.id, institution=(payload.institution or "").strip() or "University / College"))
    db.add(Subscription(user_id=user.id, plan_tier="free", status="active", doc_limit=10, ai_daily_limit=30))
    db.add(
        Notification(
            user_id=user.id,
            title="Welcome to StudyPilot AI",
            body="Upload your first lecture PDF or DOCX to begin asking cited RAG questions and generating study notes.",
            category="general",
        )
    )
    db.commit()

    token = sign_auth_token(user.id, user.email, user.role, user.token_version)
    log_audit(db, user.id, "USER_REGISTERED", "user", str(user.id), {"role": safe_role})
    return {"token": token, "user": _serialize_user(user)}


@router.post("/auth/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated by an administrator.",
        )

    token = sign_auth_token(user.id, user.email, user.role, user.token_version)
    log_audit(db, user.id, "USER_LOGIN", "user", str(user.id))
    return {"token": token, "user": _serialize_user(user)}


@router.post("/auth/logout")
def logout(
    authorization: str | None = Header(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
        decoded = verify_auth_token(token, db)
        if decoded:
            revoke_auth_token(token, user.id, int(decoded["exp"]), db)
    log_audit(db, user.id, "USER_LOGOUT", "user", str(user.id))
    return {"ok": True, "revoked": True}


@router.post("/auth/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == payload.email.strip().lower()))
    if not user:
        return {
            "message": "If an account matches that email, a password reset code has been generated.",
            "emailServiceConfigured": False,
        }

    raw_code = secrets.token_hex(4).upper()
    token_hash = hashlib.sha256(raw_code.encode("utf-8")).hexdigest()
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)

    db.add(PasswordReset(user_id=user.id, token_hash=token_hash, expires_at=expires_at))
    db.commit()
    log_audit(db, user.id, "PASSWORD_RESET_REQUESTED", "user", str(user.id))

    return {
        "message": "Email delivery (SMTP / transactional email provider) is not configured for this environment. Contact your administrator or configure SMTP credentials to send reset verification codes.",
        "emailServiceConfigured": False,
    }


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == payload.email.strip().lower()))
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid email or reset code.")

    token_hash = hashlib.sha256(payload.resetCode.strip().upper().encode("utf-8")).hexdigest()
    reset_row = db.scalar(
        select(PasswordReset)
        .where(PasswordReset.user_id == user.id, PasswordReset.token_hash == token_hash)
        .order_by(desc(PasswordReset.id))
        .limit(1)
    )
    now = datetime.now(timezone.utc)
    if not reset_row or reset_row.used or reset_row.expires_at < now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset code is invalid or expired.")

    user.password_hash = hash_password(payload.newPassword)
    user.token_version += 1
    reset_row.used = True
    db.commit()
    log_audit(db, user.id, "PASSWORD_RESET_COMPLETED", "user", str(user.id))
    return {"message": "Password updated successfully. You may now sign in."}


@router.get("/auth/me")
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = db.scalar(select(Profile).where(Profile.user_id == user.id))
    subscription = db.scalar(select(Subscription).where(Subscription.user_id == user.id))
    unread = db.scalar(
        select(func.count(Notification.id)).where(Notification.user_id == user.id, Notification.is_read.is_(False))
    ) or 0
    return {
        "user": _serialize_user(user),
        "profile": _serialize_profile(profile),
        "subscription": _serialize_subscription(subscription),
        "unreadNotifications": unread,
    }


@router.put("/profile")
def update_profile(payload: ProfileUpdateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.fullName is not None:
        if len(payload.fullName.strip()) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Full name must be at least 2 characters.")
        user.full_name = payload.fullName.strip()

    rotated_token: str | None = None
    if payload.newPassword:
        if not payload.currentPassword or not verify_password(payload.currentPassword, user.password_hash):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
        if len(payload.newPassword) < 8:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password must be at least 8 characters.")
        user.password_hash = hash_password(payload.newPassword)
        user.token_version += 1

    profile = db.scalar(select(Profile).where(Profile.user_id == user.id))
    if not profile:
        profile = Profile(user_id=user.id)
        db.add(profile)

    if payload.institution is not None:
        profile.institution = payload.institution
    if payload.academicLevel is not None:
        profile.academic_level = payload.academicLevel
    if payload.dailyStudyTargetMins is not None:
        profile.daily_study_target_mins = payload.dailyStudyTargetMins
    if payload.preferredLanguage is not None:
        profile.preferred_language = payload.preferredLanguage
    if payload.bio is not None:
        profile.bio = payload.bio

    db.commit()
    if payload.newPassword:
        rotated_token = sign_auth_token(user.id, user.email, user.role, user.token_version)
    log_audit(db, user.id, "PROFILE_UPDATED", "profile", str(user.id))
    res_payload: dict = {"user": _serialize_user(user), "profile": _serialize_profile(profile)}
    if rotated_token:
        res_payload["token"] = rotated_token
    return res_payload


@router.post("/contact", status_code=status.HTTP_201_CREATED)
def submit_contact(payload: ContactRequest, db: Session = Depends(get_db)):
    db.add(
        ContactMessage(
            name=payload.name.strip(),
            email=payload.email.strip().lower(),
            subject=(payload.subject or "General Inquiry").strip(),
            message=payload.message.strip(),
        )
    )
    db.commit()
    return {"message": "Thank you. Your inquiry has been received by the StudyPilot AI team."}
