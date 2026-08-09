import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path


EXPECTED_PAPERS = set(range(1, 11))
EXPECTED_TYPE_COUNTS = {"single": 100, "multiple": 30, "judgment": 40}
EXPECTED_QUESTION_COUNT = 1700
REQUIRED_FIELDS = {"id", "paper", "type", "number", "stem", "options", "answer"}
ALLOWED_OPTION_KEYS = set("ABCDEF")
FORBIDDEN_CONTENT_TOKENS = {"称名位单名姓号证考准区地"}


def _issue(code, message, question_id=None):
    return {"code": code, "message": message, "question_id": question_id}


def validate_bank(questions):
    """Return deterministic structural issues for a generated question bank."""
    if not isinstance(questions, list):
        return [
            _issue("invalid-root", "question bank root must be a list")
        ]

    issues = []
    records = []
    for index, question in enumerate(questions):
        if not isinstance(question, dict):
            issues.append(
                _issue(
                    "invalid-record",
                    f"question at index {index} must be an object",
                )
            )
            continue
        records.append(question)

    papers = {
        question.get("paper")
        for question in records
        if type(question.get("paper")) is int
    }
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
        (question.get("paper"), question.get("type"))
        for question in records
        if type(question.get("paper")) is int
        and isinstance(question.get("type"), str)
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

    ids = Counter(
        question.get("id")
        for question in records
        if isinstance(question.get("id"), str) and question.get("id")
    )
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
    for question in records:
        question_id = question.get("id")
        if not isinstance(question_id, str):
            question_id = None

        if set(question) != REQUIRED_FIELDS:
            issues.append(
                _issue(
                    "invalid-record",
                    "question fields must be exactly id, paper, type, number, stem, options, answer",
                    question_id,
                )
            )

        paper = question.get("paper")
        question_type = question.get("type")
        number = question.get("number")
        stem = question.get("stem")
        known_type = (
            isinstance(question_type, str)
            and question_type in EXPECTED_TYPE_COUNTS
        )
        scalar_fields_valid = (
            isinstance(question.get("id"), str)
            and bool(question.get("id"))
            and type(paper) is int
            and paper > 0
            and known_type
            and type(number) is int
            and number > 0
            and isinstance(stem, str)
            and isinstance(question.get("options"), list)
            and isinstance(question.get("answer"), list)
        )
        if not scalar_fields_valid:
            issues.append(
                _issue(
                    "invalid-record",
                    "required question fields have invalid types or values",
                    question_id,
                )
            )

        if (
            isinstance(question.get("id"), str)
            and type(paper) is int
            and known_type
            and type(number) is int
        ):
            expected_id = f"paper-{paper}-{question_type}-{number}"
            if question["id"] != expected_id:
                issues.append(
                    _issue(
                        "invalid-id",
                        f"expected canonical id {expected_id}",
                        question_id,
                    )
                )

        if not isinstance(stem, str) or not stem.strip():
            issues.append(_issue("missing-stem", "question stem is empty", question_id))

        options = question.get("options")
        option_keys = set()
        options_valid = isinstance(options, list)
        if options_valid:
            for option in options:
                if (
                    not isinstance(option, dict)
                    or set(option) != {"key", "text"}
                    or not isinstance(option.get("key"), str)
                    or option.get("key") not in ALLOWED_OPTION_KEYS
                    or not isinstance(option.get("text"), str)
                    or not option.get("text", "").strip()
                    or option.get("key") in option_keys
                ):
                    options_valid = False
                    continue
                option_keys.add(option["key"])
        if not options_valid:
            issues.append(
                _issue(
                    "invalid-options",
                    "options must be objects with unique A-F keys and nonblank text",
                    question_id,
                )
            )

        answer = question.get("answer")
        answer_is_list = isinstance(answer, list)
        answer_keys = (
            answer
            if answer_is_list
            and all(isinstance(key, str) for key in answer)
            else []
        )
        distinct_answers = set(answer_keys)
        answer_structure_valid = (
            answer_is_list
            and len(answer_keys) == len(answer)
            and all(key in ALLOWED_OPTION_KEYS for key in answer_keys)
            and len(distinct_answers) == len(answer_keys)
        )
        if question_type == "multiple":
            cardinality_valid = len(distinct_answers) >= 2
        elif question_type in ("single", "judgment"):
            cardinality_valid = len(distinct_answers) == 1
        else:
            cardinality_valid = False
        if not answer_structure_valid or not cardinality_valid:
            issues.append(
                _issue(
                    "invalid-answer",
                    "answer must contain unique A-F keys with valid type cardinality",
                    question_id,
                )
            )
        if not answer_is_list or not cardinality_valid:
            required_count = 2 if question_type == "multiple" else 1
            issues.append(
                _issue(
                    "missing-answer",
                    f"{question_type} question requires at least {required_count} answer(s)",
                    question_id,
                )
            )
        if answer_structure_valid:
            missing_options = sorted(distinct_answers - option_keys)
            if missing_options:
                issues.append(
                    _issue(
                        "answer-not-in-options",
                        f"answer keys not present in options: {', '.join(missing_options)}",
                        question_id,
                    )
                )

        contains_noise = isinstance(stem, str) and any(
            token in stem for token in FORBIDDEN_CONTENT_TOKENS
        )
        if isinstance(options, list):
            contains_noise = contains_noise or any(
                isinstance(option, dict)
                and isinstance(option.get("text"), str)
                and any(
                    token in option["text"] for token in FORBIDDEN_CONTENT_TOKENS
                )
                for option in options
            )
        if contains_noise:
            issues.append(
                _issue(
                    "content-noise",
                    "question contains known PDF form noise",
                    question_id,
                )
            )

        key = (paper, question_type)
        if type(paper) is int and known_type and type(number) is int:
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

    try:
        with args.bank.open(encoding="utf-8") as stream:
            questions = json.load(stream)
    except (OSError, json.JSONDecodeError) as error:
        print(f"invalid-root: unable to read question bank: {error}")
        return 1
    issues = validate_bank(questions)
    if issues:
        for issue in issues:
            print(f"{issue['code']}: {issue['message']}")
        return 1

    print("10 papers, 1700 questions, 0 errors")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
