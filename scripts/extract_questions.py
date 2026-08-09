import argparse
import json
import re
from collections import Counter
from pathlib import Path

try:
    from scripts.validate_questions import validate_bank
except ModuleNotFoundError:
    from validate_questions import validate_bank


TYPE_HEADINGS = {"一、单选题": "single", "二、多选题": "multiple", "三、判断题": "judgment"}
QUESTION_RE = re.compile(r"^(\d+)[、.]\s*(.*)$")
OPTION_RE = re.compile(r"^([A-F])[、.]\s*(.*)$")
ANSWER_RE = re.compile(r"【参考答案】\s*([A-F]+)")
PAGE_NOISE_RE = re.compile(r"^第\s*\d+\s*页$")
PAPER_NUMBER_RE = re.compile(r"第(\d+)套")
FORM_NOISE_LINES = {"称名位单名姓号证考准区地"}
FORM_NOISE_SEQUENCE = tuple("称名位单名姓号证考准区地")


def extract_pdf(path: str | Path) -> str:
    """Extract text from every page of a PDF using stable tolerances."""
    import pdfplumber

    with pdfplumber.open(path) as pdf:
        return "\n".join(
            page.extract_text(x_tolerance=2, y_tolerance=3) or "" for page in pdf.pages
        )


def _content_lines(text):
    lines = [raw_line.strip() for raw_line in text.splitlines()]
    index = 0
    while index < len(lines):
        if tuple(lines[index : index + len(FORM_NOISE_SEQUENCE)]) == FORM_NOISE_SEQUENCE:
            index += len(FORM_NOISE_SEQUENCE)
            continue
        line = lines[index]
        index += 1
        if line:
            yield line


def parse_questions(text: str, paper: int = 1) -> list[dict]:
    """Parse extracted question text into answered question records."""
    questions = []
    active_type = None
    active_question = None
    active_option = None

    for line in _content_lines(text):
        if PAGE_NOISE_RE.match(line) or line in FORM_NOISE_LINES:
            continue

        heading_type = next(
            (
                question_type
                for heading, question_type in TYPE_HEADINGS.items()
                if line == heading or line.startswith(f"{heading} ")
            ),
            None,
        )
        if heading_type:
            active_type = heading_type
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


def _paper_number(path):
    match = PAPER_NUMBER_RE.search(path.name)
    if not match:
        raise ValueError(f"PDF filename does not contain 第N套: {path.name}")
    return int(match.group(1))


def _write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description="Extract the ten PDF question papers")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args(argv)

    pdfs = sorted(
        (
            path
            for path in args.input.glob("*.pdf")
            if PAPER_NUMBER_RE.search(path.name)
        ),
        key=_paper_number,
    )
    questions = []
    for pdf in pdfs:
        paper = _paper_number(pdf)
        questions.extend(parse_questions(extract_pdf(pdf), paper=paper))

    issues = validate_bank(questions)
    if issues:
        for issue in issues:
            print(f"{issue['code']}: {issue['message']}")
        return 1

    counts = Counter((question["paper"], question["type"]) for question in questions)
    report = {
        "paperCount": len({question["paper"] for question in questions}),
        "questionCount": len(questions),
        "perPaper": {
            str(paper): {
                question_type: counts[(paper, question_type)]
                for question_type in ("single", "multiple", "judgment")
            }
            for paper in range(1, 11)
        },
        "warnings": [],
    }
    _write_json(args.output, questions)
    _write_json(args.report, report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
