from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .auth import hash_password
from .config import settings
from .models import (
    AiTelemetry,
    Answer,
    Assignment,
    AssignmentSubmission,
    AuditLog,
    ContentReport,
    Conversation,
    Course,
    DiscussionComment,
    DiscussionPost,
    Document,
    DocumentChunk,
    Enrollment,
    Flashcard,
    Message,
    Note,
    Notification,
    PlatformSetting,
    Profile,
    Question,
    Quiz,
    QuizAttempt,
    StudyPlan,
    StudyTask,
    Subscription,
    User,
)


def seed_demo_data(db: Session) -> None:
    count = db.scalar(select(func.count(User.id))) or 0
    if count > 0:
        return

    demo_pass = hash_password("StudyPilot123!")

    student = User(email="student@studypilot.demo", password_hash=demo_pass, full_name="Aisha Khan (Demo Student)", role="student", is_demo=True)
    teacher = User(email="teacher@studypilot.demo", password_hash=demo_pass, full_name="Dr. Sara Ahmed (Demo Teacher)", role="teacher", is_demo=True)
    admin = User(email="admin@studypilot.demo", password_hash=demo_pass, full_name="Zainab Tariq (Demo Admin)", role="admin", is_demo=True)
    student2 = User(email="daniel@studypilot.demo", password_hash=demo_pass, full_name="Daniel Brooks (Demo Student)", role="student", is_demo=True)
    db.add_all([student, teacher, admin, student2])
    db.flush()

    db.add_all([
        Profile(user_id=student.id, avatar_url="/src/assets/images/avatar_student_aisha_1796224327245.jpg", institution="National University of Sciences & Tech", academic_level="BSCS — Semester 6", daily_study_target_mins=150, bio="Final-year Computer Science undergraduate focusing on Database Systems and Machine Learning."),
        Profile(user_id=teacher.id, avatar_url="/src/assets/images/avatar_professor_sara_1796224327613.jpg", institution="National University of Sciences & Tech", academic_level="Associate Professor", daily_study_target_mins=60, bio="Teaching Relational Databases, Query Optimization, and Algorithms."),
        Profile(user_id=admin.id, avatar_url="", institution="StudyPilot AI Operations", academic_level="Platform Administrator", daily_study_target_mins=60, bio="Platform reliability, content moderation, and AI service monitoring."),
        Profile(user_id=student2.id, avatar_url="/src/assets/images/avatar_student_daniel_1796224326701.jpg", institution="National University of Sciences & Tech", academic_level="BSCS — Semester 6", daily_study_target_mins=120, bio="Engineering student studying Operating Systems and Algorithms."),
    ])

    db.add_all([
        Subscription(user_id=student.id, plan_tier="premium", status="active", doc_limit=50, ai_daily_limit=200),
        Subscription(user_id=teacher.id, plan_tier="institution", status="active", doc_limit=250, ai_daily_limit=1000),
        Subscription(user_id=admin.id, plan_tier="institution", status="active", doc_limit=999, ai_daily_limit=9999),
        Subscription(user_id=student2.id, plan_tier="free", status="active", doc_limit=10, ai_daily_limit=30),
    ])

    c1 = Course(teacher_id=teacher.id, code="CS-301", title="Database Management Systems", subject="Database Systems", description="Relational algebra, ER modeling, SQL, Normalization (1NF-BCNF), B+ Trees, and ACID transactions.", enrollment_code="CS301-FALL")
    c2 = Course(teacher_id=teacher.id, code="CS-302", title="Design & Analysis of Algorithms", subject="Algorithms", description="Divide and conquer, dynamic programming, greedy algorithms, graph traversal, and NP-completeness.", enrollment_code="CS302-FALL")
    c3 = Course(teacher_id=teacher.id, code="CS-305", title="Operating Systems Concepts", subject="Operating Systems", description="Process scheduling, deadlocks, virtual memory paging, and file system internals.", enrollment_code="CS305-FALL")
    db.add_all([c1, c2, c3])
    db.flush()

    db.add_all([
        Enrollment(course_id=c1.id, student_id=student.id, progress_pct=68),
        Enrollment(course_id=c2.id, student_id=student.id, progress_pct=82),
        Enrollment(course_id=c3.id, student_id=student.id, progress_pct=54),
        Enrollment(course_id=c1.id, student_id=student2.id, progress_pct=74),
        Enrollment(course_id=c2.id, student_id=student2.id, progress_pct=61),
    ])

    db_p1 = "Chapter 4: Database Normalization and Functional Dependencies.\nNormalization is the systematic process of organizing relational database tables to minimize data redundancy and eliminate insertion, update, and deletion anomalies."
    db_p2 = "Second Normal Form (2NF): A relation is in 2NF if it is in 1NF and every non-prime attribute is fully functionally dependent on the entire primary key. Third Normal Form (3NF) eliminates transitive dependencies."
    db_p3 = "Chapter 5: B+ Tree Indexing & Query Execution. A B+ Tree stores data pointers exclusively in leaf nodes linked sequentially in a doubly-linked list for fast range scans."
    algo_p1 = "Dynamic Programming solves complex optimization problems with Optimal Substructure and Overlapping Subproblems via memoization or bottom-up tabulation."
    algo_p2 = "Dijkstra's algorithm computes shortest paths in O((V + E) log V) with non-negative weights; Bellman-Ford handles negative-weight edges in O(VE)."
    os_p1 = "Round Robin CPU scheduling assigns a fixed time quantum q; virtual memory paging raises a page fault when a referenced page is absent from RAM."

    d1 = Document(user_id=student.id, course_id=c1.id, title="Lecture 04-05: Normalization & B+ Trees", original_filename="CS301_Normalization_BTrees.pdf", file_type="pdf", file_size_bytes=428500, subject="Database Systems", page_count=3, processing_status="completed", extracted_text=f"{db_p1}\n\n{db_p2}\n\n{db_p3}")
    d2 = Document(user_id=student.id, course_id=c2.id, title="Lecture 07: Dynamic Programming & Shortest Paths", original_filename="CS302_DP_Dijkstra.pdf", file_type="pdf", file_size_bytes=312000, subject="Algorithms", page_count=2, processing_status="completed", extracted_text=f"{algo_p1}\n\n{algo_p2}")
    d3 = Document(user_id=student.id, course_id=c3.id, title="Lecture 06: Scheduling & Virtual Memory", original_filename="CS305_Scheduling_Paging.docx", file_type="docx", file_size_bytes=214000, subject="Operating Systems", page_count=1, processing_status="completed", extracted_text=os_p1)
    db.add_all([d1, d2, d3])
    db.flush()

    db.add_all([
        DocumentChunk(document_id=d1.id, chunk_index=0, page_number=1, content=db_p1, token_count=len(db_p1.split())),
        DocumentChunk(document_id=d1.id, chunk_index=1, page_number=2, content=db_p2, token_count=len(db_p2.split())),
        DocumentChunk(document_id=d1.id, chunk_index=2, page_number=3, content=db_p3, token_count=len(db_p3.split())),
        DocumentChunk(document_id=d2.id, chunk_index=0, page_number=1, content=algo_p1, token_count=len(algo_p1.split())),
        DocumentChunk(document_id=d2.id, chunk_index=1, page_number=2, content=algo_p2, token_count=len(algo_p2.split())),
        DocumentChunk(document_id=d3.id, chunk_index=0, page_number=1, content=os_p1, token_count=len(os_p1.split())),
    ])

    conv = Conversation(user_id=student.id, document_id=d1.id, subject="Database Systems", title="Difference between 2NF and 3NF")
    db.add(conv)
    db.flush()
    db.add_all([
        Message(conversation_id=conv.id, role="user", content="Explain the difference between 2NF and 3NF based on my uploaded Database Systems lecture.", citations_json=[], mode="standard"),
        Message(
            conversation_id=conv.id,
            role="assistant",
            content="Based on your lecture notes [Lecture 04-05: Normalization & B+ Trees, p. 2]: 2NF eliminates partial dependencies on composite primary keys, while 3NF eliminates transitive dependencies.",
            citations_json=[{"documentId": d1.id, "documentTitle": d1.title, "pageNumber": 2, "excerpt": db_p2}],
            mode="standard",
        ),
    ])

    db.add_all([
        Note(user_id=student.id, document_id=d1.id, subject="Database Systems", title="Database Normalization Revision Guide (1NF–BCNF)", summary_mode="exam", content_markdown="# Database Normalization Exam Notes\n- **1NF**: Atomic values\n- **2NF**: No partial dependency\n- **3NF**: No transitive dependency"),
        Note(user_id=student.id, document_id=d2.id, subject="Algorithms", title="Dynamic Programming & Shortest Paths Detailed Notes", summary_mode="detailed", content_markdown="# Dynamic Programming & Dijkstra's Algorithm\n- Optimal Substructure + Overlapping Subproblems"),
    ])

    q1 = Quiz(user_id=student.id, course_id=c1.id, document_id=d1.id, title="Database Normalization Diagnostic", subject="Database Systems", chapter="Database Normalization", difficulty="Medium", time_limit_mins=10, is_assigned=True)
    q2 = Quiz(user_id=student.id, course_id=c2.id, document_id=d2.id, title="Dynamic Programming & Graph Paths", subject="Algorithms", chapter="Dynamic Programming", difficulty="Medium", time_limit_mins=15, is_assigned=False)
    db.add_all([q1, q2])
    db.flush()

    qq1 = Question(quiz_id=q1.id, question_type="mcq", prompt="Which normal form explicitly eliminates partial dependencies?", options_json=["1NF", "2NF", "3NF", "4NF"], correct_answer="2NF", explanation="2NF removes partial dependencies.", topic_tag="Database Normalization (2NF)")
    qq2 = Question(quiz_id=q1.id, question_type="mcq", prompt="Transitive dependencies violate which normal form?", options_json=["1NF", "2NF", "3NF", "UNF"], correct_answer="3NF", explanation="3NF removes transitive dependencies.", topic_tag="Database Normalization (3NF)")
    qq3 = Question(quiz_id=q2.id, question_type="mcq", prompt="What are the two core requirements of Dynamic Programming?", options_json=["Greedy & sorting", "Optimal substructure & overlapping subproblems", "Hashing", "Recursion"], correct_answer="Optimal substructure & overlapping subproblems", explanation="DP caches overlapping subproblems.", topic_tag="Dynamic Programming")
    db.add_all([qq1, qq2, qq3])
    db.flush()

    a1 = QuizAttempt(quiz_id=q1.id, user_id=student.id, score_pct=45, correct_count=1, total_questions=2, duration_seconds=340)
    a2 = QuizAttempt(quiz_id=q2.id, user_id=student.id, score_pct=90, correct_count=1, total_questions=1, duration_seconds=200)
    db.add_all([a1, a2])
    db.flush()
    db.add_all([
        Answer(attempt_id=a1.id, question_id=qq1.id, user_answer="3NF", is_correct=False, feedback="Partial dependency is resolved by 2NF."),
        Answer(attempt_id=a1.id, question_id=qq2.id, user_answer="3NF", is_correct=True, feedback="Correct."),
        Answer(attempt_id=a2.id, question_id=qq3.id, user_answer="Optimal substructure & overlapping subproblems", is_correct=True, feedback="Correct."),
    ])

    db.add_all([
        Flashcard(user_id=student.id, document_id=d1.id, subject="Database Systems", question="What distinguishes 3NF from BCNF?", answer="BCNF requires every determinant to be a superkey.", is_favorite=True, correct_count=1, incorrect_count=2),
        Flashcard(user_id=student.id, document_id=d2.id, subject="Algorithms", question="Time complexity of Dijkstra with binary min-heap?", answer="O((V + E) log V) for non-negative edges.", is_favorite=True, correct_count=3, incorrect_count=0),
    ])

    p1 = StudyPlan(user_id=student.id, subject="Database Systems", exam_date=date.today() + timedelta(days=12), daily_target_mins=90, ai_strategy_summary="Prioritize 1NF, 2NF, 3NF, and BCNF decomposition drills.")
    db.add(p1)
    db.flush()
    db.add_all([
        StudyTask(plan_id=p1.id, user_id=student.id, subject="Database Systems", title="Revise 1NF, 2NF, and 3NF dependency examples", scheduled_date=date.today(), duration_mins=45, priority="High", is_completed=False),
        StudyTask(plan_id=p1.id, user_id=student.id, subject="Algorithms", title="Review 0/1 Knapsack bottom-up table derivation", scheduled_date=date.today() + timedelta(days=1), duration_mins=45, priority="Medium", is_completed=False),
    ])

    asg1 = Assignment(course_id=c1.id, teacher_id=teacher.id, title="Schema Normalization Lab 03", description="Decompose University Enrollment relation into 3NF and BCNF.", due_date=date.today() + timedelta(days=8), max_score=100)
    db.add(asg1)
    db.flush()
    db.add(AssignmentSubmission(assignment_id=asg1.id, student_id=student.id, submission_text="Decomposed into Student(SID, Name), Course(CID, Title), Enrollment(SID, CID, Grade).", score=None, teacher_feedback=""))

    post1 = DiscussionPost(user_id=student.id, subject="Database Systems", title="How to quickly spot a 2NF vs 3NF violation on exam questions?", body="Any reliable checklist for composite keys?", likes_count=7)
    post2 = DiscussionPost(user_id=student2.id, subject="Operating Systems", title="Off-topic promotional link test post (Sample Moderation Item)", body="Check out unrelated external links.", is_reported=True)
    db.add_all([post1, post2])
    db.flush()
    db.add(DiscussionComment(post_id=post1.id, user_id=teacher.id, body="Check LHS of every FD: proper subset of a candidate key violates 2NF."))
    db.add(ContentReport(post_id=post2.id, reporter_id=student.id, reason="Off-topic promotional content.", status="open"))

    db.add_all([
        Notification(user_id=student.id, title="Weak Topic Alert: Database Normalization", body="You scored 45% in Database Normalization. Revise 2NF and 3NF.", category="weakness"),
        Notification(user_id=admin.id, title="Moderation Queue: 1 Open Report", body="A community post was flagged for administrator review.", category="moderation"),
    ])

    db.add_all([
        PlatformSetting(key="primary_ai_model", value=settings.PRIMARY_AI_MODEL),
        PlatformSetting(key="fallback_ai_model", value=settings.FALLBACK_AI_MODEL),
        PlatformSetting(key="max_upload_mb", value="15"),
        PlatformSetting(key="rate_limit_rpm", value="60"),
        PlatformSetting(key="payment_gateway_configured", value="true" if settings.STRIPE_SECRET_KEY else "false"),
    ])

    db.add(AiTelemetry(user_id=student.id, operation="rag_assistant", model_used=settings.PRIMARY_AI_MODEL, latency_ms=840, status="success"))
    db.add(AuditLog(user_id=admin.id, action="SYSTEM_BOOTSTRAP", resource_type="database", resource_id="init", metadata_json={"seeded": True}))
    db.commit()
