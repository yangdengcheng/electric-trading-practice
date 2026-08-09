import re
from pathlib import Path


TYPE_HEADINGS = {"一、单选题": "single", "二、多选题": "multiple", "三、判断题": "judgment"}
QUESTION_RE = re.compile(r"^(\d+)[、.]\s*(.*)$")
OPTION_RE = re.compile(r"^([A-F])[、.]\s*(.*)$")
ANSWER_RE = re.compile(r"【参考答案】\s*([A-F]+)")
PAGE_NOISE_RE = re.compile(r"^第\s*\d+\s*页$")


def extract_pdf(path: str | Path) -> str:
    """Extract text from every page of a PDF using stable tolerances."""
    import pdfplumber

    with pdfplumber.open(path) as pdf:
        return "\n".join(
            page.extract_text(x_tolerance=2, y_tolerance=3) or "" for page in pdf.pages
        )


def parse_questions(text: str, paper: int = 1) -> list[dict]:
    """Parse extracted question text into answered question records."""
    questions = []
    active_type = None
    active_question = None
    active_option = None

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue

        if PAGE_NOISE_RE.match(line):
            continue

        if line in TYPE_HEADINGS:
            active_type = TYPE_HEADINGS[line]
            active_question = None
            active_option = None
            continue

        question_match = QUESTION_RE.match(line)
        if active_type and active_question is None and question_match:
            active_question = {
                "paper": paper,
                "type": active_type,
                "number": int(question_match.group(1)),
                "stem": question_match.group(2),
                "options": [],
            }
            active_option = None
            continue

        option_match = OPTION_RE.match(line)
        if active_question and option_match:
            active_option = {"key": option_match.group(1), "text": option_match.group(2)}
            active_question["options"].append(active_option)
            continue

        answer_match = ANSWER_RE.search(line)
        if active_question and answer_match:
            answer = sorted(answer_match.group(1))
            questions.append(
                {
                    "id": (
                        f"paper-{paper}-{active_question['type']}-"
                        f"{active_question['number']}"
                    ),
                    "paper": paper,
                    "type": active_question["type"],
                    "number": active_question["number"],
                    "stem": active_question["stem"],
                    "options": active_question["options"],
                    "answer": answer,
                }
            )
            active_question = None
            active_option = None
            continue

        if active_question:
            if active_option:
                active_option["text"] += line
            else:
                active_question["stem"] += line

    return questions
