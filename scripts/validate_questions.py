import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path


EXPECTED_PAPERS = set(range(1, 11))
EXPECTED_TYPE_COUNTS = {"single": 100, "multiple": 30, "judgment": 40}
EXPECTED_QUESTION_COUNT = 1700


def _issue(code, message, question_id=None):
    return {"code": code, "message": message, "question_id": question_id}


def validate_bank(questions):
    """Return deterministic structural issues for a generated question bank."""
    issues = []
    papers = {question.get("paper") for question in questions}
    if papers != EXPECTED_PAPERS:
        issues.append(
            _issue(
                "paper-count",
                f"expected papers 1..10, found {sorted(p for p in papers if isinstance(p, int))}",
            )
        )

    if len(questions) != EXPECTED_QUESTION_COUNT:
        issues.append(
            _issue(
                "question-count",
                f"expected {EXPECTED_QUESTION_COUNT} questions, found {len(questions)}",
            )
        )

    by_paper_type = Counter(
        (question.get("paper"), question.get("type")) for question in questions
    )
    for paper in range(1, 11):
        paper_count = sum(
            count
            for (found_paper, _question_type), count in by_paper_type.items()
            if found_paper == paper
        )
        if paper_count != 170:
            issues.append(
                _issue(
                    "question-count",
                    f"paper {paper}: expected 170 questions, found {paper_count}",
                )
            )
        for question_type, expected in EXPECTED_TYPE_COUNTS.items():
            actual = by_paper_type[(paper, question_type)]
            if actual != expected:
                issues.append(
                    _issue(
                        "type-count",
                        f"paper {paper} {question_type}: expected {expected}, found {actual}",
                    )
                )

    ids = Counter(question.get("id") for question in questions)
    duplicate_ids = sorted(
        (question_id for question_id, count in ids.items() if count > 1),
        key=lambda value: str(value),
    )
    for question_id in duplicate_ids:
        issues.append(
            _issue(
                "duplicate-id",
                f"question id occurs {ids[question_id]} times: {question_id}",
                question_id,
            )
        )

    numbers = defaultdict(list)
    for question in questions:
        question_id = question.get("id")
        stem = question.get("stem")
        if not isinstance(stem, str) or not stem.strip():
            issues.append(_issue("missing-stem", "question stem is empty", question_id))

        answer = question.get("answer")
        question_type = question.get("type")
        required_count = 2 if question_type == "multiple" else 1
        if not isinstance(answer, list) or len(answer) < required_count:
            issues.append(
                _issue(
                    "missing-answer",
                    f"{question_type} question requires at least {required_count} answer(s)",
                    question_id,
                )
            )
        elif question_type in {"single", "judgment"} and len(answer) != 1:
            issues.append(
                _issue(
                    "missing-answer",
                    f"{question_type} question requires exactly one answer",
                    question_id,
                )
            )

        option_keys = {
            option.get("key")
            for option in question.get("options", [])
            if isinstance(option, dict)
        }
        if isinstance(answer, list):
            missing_options = sorted(set(answer) - option_keys)
            if missing_options:
                issues.append(
                    _issue(
                        "answer-not-in-options",
                        f"answer keys not present in options: {', '.join(missing_options)}",
                        question_id,
                    )
                )

        key = (question.get("paper"), question_type)
        number = question.get("number")
        if isinstance(number, int):
            numbers[key].append(number)

    for paper in range(1, 11):
        for question_type, expected_count in EXPECTED_TYPE_COUNTS.items():
            actual_numbers = sorted(numbers[(paper, question_type)])
            expected_numbers = list(range(1, expected_count + 1))
            if actual_numbers != expected_numbers:
                issues.append(
                    _issue(
                        "number-gap",
                        f"paper {paper} {question_type}: numbers must be consecutive 1..{expected_count}",
                    )
                )

    return issues


def main(argv=None):
    parser = argparse.ArgumentParser(description="Validate the generated question bank")
    parser.add_argument("bank", type=Path)
    args = parser.parse_args(argv)

    with args.bank.open(encoding="utf-8") as stream:
        questions = json.load(stream)
    issues = validate_bank(questions)
    if issues:
        for issue in issues:
            print(f"{issue['code']}: {issue['message']}")
        return 1

    print("10 papers, 1700 questions, 0 errors")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
