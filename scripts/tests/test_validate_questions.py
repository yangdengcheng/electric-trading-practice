import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from scripts.validate_questions import main, validate_bank


TYPE_COUNTS = {"single": 100, "multiple": 30, "judgment": 40}


def make_question(paper, question_type, number):
    answer = ["A", "B"] if question_type == "multiple" else ["A"]
    return {
        "id": f"paper-{paper}-{question_type}-{number}",
        "paper": paper,
        "type": question_type,
        "number": number,
        "stem": f"第 {number} 题",
        "options": [
            {"key": "A", "text": "选项 A"},
            {"key": "B", "text": "选项 B"},
        ],
        "answer": answer,
    }


def make_valid_bank():
    return [
        make_question(paper, question_type, number)
        for paper in range(1, 11)
        for question_type, count in TYPE_COUNTS.items()
        for number in range(1, count + 1)
    ]


def issue_codes(questions):
    issues = validate_bank(questions)
    for issue in issues:
        if set(issue) != {"code", "message", "question_id"}:
            raise AssertionError(f"unexpected issue shape: {issue}")
    return {issue["code"] for issue in issues}


class ValidateBankTests(unittest.TestCase):
    def test_accepts_complete_bank(self):
        self.assertEqual(validate_bank(make_valid_bank()), [])

    def test_reports_paper_count(self):
        questions = [q for q in make_valid_bank() if q["paper"] != 10]
        self.assertIn("paper-count", issue_codes(questions))

    def test_reports_question_count(self):
        questions = make_valid_bank()
        questions.pop()
        self.assertIn("question-count", issue_codes(questions))

    def test_reports_type_count(self):
        questions = make_valid_bank()
        questions[0]["type"] = "multiple"
        self.assertIn("type-count", issue_codes(questions))

    def test_reports_missing_stem(self):
        questions = make_valid_bank()
        questions[0]["stem"] = "  "
        self.assertIn("missing-stem", issue_codes(questions))

    def test_reports_missing_answer_for_empty_answer(self):
        questions = make_valid_bank()
        questions[0]["answer"] = []
        self.assertIn("missing-answer", issue_codes(questions))

    def test_reports_missing_answer_for_invalid_type_cardinality(self):
        questions = make_valid_bank()
        questions[0]["answer"] = ["A", "B"]
        multiple = next(q for q in questions if q["type"] == "multiple")
        multiple["answer"] = ["A"]
        judgment = next(q for q in questions if q["type"] == "judgment")
        judgment["answer"] = ["A", "B"]
        self.assertEqual(
            [
                issue["code"]
                for issue in validate_bank(questions)
                if issue["code"] == "missing-answer"
            ],
            ["missing-answer", "missing-answer", "missing-answer"],
        )

    def test_reports_answer_not_in_options(self):
        questions = make_valid_bank()
        questions[0]["answer"] = ["C"]
        self.assertIn("answer-not-in-options", issue_codes(questions))

    def test_reports_duplicate_id(self):
        questions = make_valid_bank()
        questions[1]["id"] = questions[0]["id"]
        self.assertIn("duplicate-id", issue_codes(questions))

    def test_reports_number_gap(self):
        questions = make_valid_bank()
        questions[99]["number"] = 101
        questions[99]["id"] = "paper-1-single-101"
        self.assertIn("number-gap", issue_codes(questions))

    def test_reports_invalid_root_without_raising(self):
        self.assertEqual(
            validate_bank({"questions": []}),
            [
                {
                    "code": "invalid-root",
                    "message": "question bank root must be a list",
                    "question_id": None,
                }
            ],
        )

    def test_reports_non_dict_question_entry(self):
        questions = make_valid_bank()
        questions[0] = "not a question"
        self.assertIn("invalid-record", issue_codes(questions))

    def test_reports_missing_extra_and_wrong_type_required_fields(self):
        cases = []
        missing = make_valid_bank()
        del missing[0]["paper"]
        cases.append(missing)
        extra = make_valid_bank()
        extra[0]["sourcePage"] = 1
        cases.append(extra)
        for field, value in (
            ("id", 1),
            ("paper", "1"),
            ("type", []),
            ("number", "1"),
            ("stem", []),
            ("options", "not a list"),
            ("answer", "A"),
        ):
            wrong_type = make_valid_bank()
            wrong_type[0][field] = value
            cases.append(wrong_type)

        for questions in cases:
            with self.subTest(record=questions[0]):
                self.assertIn("invalid-record", issue_codes(questions))

    def test_reports_noncanonical_id(self):
        questions = make_valid_bank()
        questions[0]["id"] = "paper-1-single-001"
        self.assertIn("invalid-id", issue_codes(questions))

    def test_reports_malformed_options(self):
        malformed_options = [
            "not a list",
            ["not a mapping"],
            [{"key": "A", "text": "甲", "extra": True}],
            [{"key": 1, "text": "甲"}],
            [{"key": "G", "text": "甲"}],
            [{"key": "A", "text": "  "}],
            [{"key": "A", "text": "甲"}, {"key": "A", "text": "乙"}],
        ]
        for options in malformed_options:
            questions = make_valid_bank()
            questions[0]["options"] = options
            with self.subTest(options=options):
                self.assertIn("invalid-options", issue_codes(questions))

    def test_reports_malformed_answers_and_uses_distinct_cardinality(self):
        malformed_answers = [
            "A",
            [1],
            ["G"],
            ["A", "A"],
        ]
        for answer in malformed_answers:
            questions = make_valid_bank()
            multiple = next(q for q in questions if q["type"] == "multiple")
            multiple["answer"] = answer
            with self.subTest(answer=answer):
                self.assertIn("invalid-answer", issue_codes(questions))
                if answer == ["A", "A"]:
                    self.assertIn("missing-answer", issue_codes(questions))

    def test_reports_known_content_noise_in_stem_or_option(self):
        for field in ("stem", "option"):
            questions = make_valid_bank()
            if field == "stem":
                questions[0]["stem"] += "称名位单名姓号证考准区地"
            else:
                questions[0]["options"][0]["text"] += "称名位单名姓号证考准区地"
            with self.subTest(field=field):
                self.assertIn("content-noise", issue_codes(questions))

    def test_cli_returns_one_for_invalid_json_and_invalid_root(self):
        with tempfile.TemporaryDirectory() as directory:
            for content in ("{broken", json.dumps({"questions": []})):
                path = Path(directory) / "questions.json"
                path.write_text(content, encoding="utf-8")
                output = io.StringIO()
                with redirect_stdout(output):
                    result = main([str(path)])
                self.assertEqual(result, 1)
                self.assertTrue(output.getvalue().startswith("invalid-root:"))


if __name__ == "__main__":
    unittest.main()
