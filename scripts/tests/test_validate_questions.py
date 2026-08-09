import unittest

from scripts.validate_questions import validate_bank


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


if __name__ == "__main__":
    unittest.main()
