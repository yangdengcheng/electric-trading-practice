import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import scripts.extract_questions as extractor
from scripts.extract_questions import parse_questions


FIXTURE_TEXT = """电力交易员高级工样卷
第 1 页
一、单选题
以下为单项选择题，请选择最符合题意的选项。
1、 电能与备用联合出清模式下，主要区别不包
括（）。
A、负荷预测更
新
B、备用品种不同
【参考答案】B
二、多选题
1. 下列说法正确的是（）。
A. 说法一
B. 说法二
C. 说法三
【参考答案】CA
三、判断题
1、电力市场支持资源优化配置。
A、正确
B、错误
【参考答案】A
本试卷共 3 题
"""


class ParseQuestionsTests(unittest.TestCase):
    def test_extract_pdf_joins_pages_with_requested_tolerances(self):
        pages = [Mock(), Mock()]
        pages[0].extract_text.return_value = "第一页"
        pages[1].extract_text.return_value = None
        pdf = Mock()
        pdf.pages = pages
        pdf.__enter__ = Mock(return_value=pdf)
        pdf.__exit__ = Mock(return_value=False)
        open_pdf = Mock(return_value=pdf)

        with patch.dict("sys.modules", {"pdfplumber": SimpleNamespace(open=open_pdf)}):
            self.assertTrue(hasattr(extractor, "extract_pdf"))
            self.assertEqual(extractor.extract_pdf("sample.pdf"), "第一页\n")

        open_pdf.assert_called_once_with("sample.pdf")
        for page in pages:
            page.extract_text.assert_called_once_with(x_tolerance=2, y_tolerance=3)

    def test_parses_all_question_types_with_exact_shape(self):
        self.assertEqual(
            parse_questions(FIXTURE_TEXT, paper=1),
            [
                {
                    "id": "paper-1-single-1",
                    "paper": 1,
                    "type": "single",
                    "number": 1,
                    "stem": "电能与备用联合出清模式下，主要区别不包括（）。",
                    "options": [
                        {"key": "A", "text": "负荷预测更新"},
                        {"key": "B", "text": "备用品种不同"},
                    ],
                    "answer": ["B"],
                },
                {
                    "id": "paper-1-multiple-1",
                    "paper": 1,
                    "type": "multiple",
                    "number": 1,
                    "stem": "下列说法正确的是（）。",
                    "options": [
                        {"key": "A", "text": "说法一"},
                        {"key": "B", "text": "说法二"},
                        {"key": "C", "text": "说法三"},
                    ],
                    "answer": ["A", "C"],
                },
                {
                    "id": "paper-1-judgment-1",
                    "paper": 1,
                    "type": "judgment",
                    "number": 1,
                    "stem": "电力市场支持资源优化配置。",
                    "options": [
                        {"key": "A", "text": "正确"},
                        {"key": "B", "text": "错误"},
                    ],
                    "answer": ["A"],
                },
            ],
        )

    def test_joins_wrapped_option_text_without_spaces(self):
        questions = parse_questions(FIXTURE_TEXT)

        self.assertEqual(questions[0]["options"][0]["text"], "负荷预测更新")

    def test_numeric_continuation_does_not_replace_active_question(self):
        text = """一、单选题
1、现货市场价格单位是什么？
A、价格上限为
1.0 元/千瓦时
B、其他单位
【参考答案】A
"""

        questions = parse_questions(text)

        self.assertEqual(questions[0]["stem"], "现货市场价格单位是什么？")
        self.assertEqual(
            questions[0]["options"][0],
            {"key": "A", "text": "价格上限为1.0 元/千瓦时"},
        )

    def test_page_noise_is_not_appended_to_wrapped_content(self):
        text = """一、单选题
1、跨页题干前半
第 2 页
题干后半
A、跨页选项前半
第 3 页
选项后半
B、其他选项
【参考答案】A
"""

        question = parse_questions(text)[0]

        self.assertEqual(question["stem"], "跨页题干前半题干后半")
        self.assertEqual(
            question["options"][0],
            {"key": "A", "text": "跨页选项前半选项后半"},
        )

    def test_ignores_headers_and_noise_lines(self):
        questions = parse_questions(FIXTURE_TEXT)

        self.assertEqual([question["number"] for question in questions], [1, 1, 1])
        self.assertEqual(len(questions), 3)

    def test_accepts_real_section_heading_with_counts_on_same_line(self):
        text = """一、单选题 （本大题共 100道小题，每题 0.50分，共 50.00分。）
1、实时市场出清周期是（）。
A、15 分钟
B、30 分钟
【参考答案】A
"""

        self.assertEqual(parse_questions(text)[0]["id"], "paper-1-single-1")

    def test_ignores_exact_standalone_form_noise_after_an_option(self):
        text = """一、单选题
1、系统边际电价是（）。
A、节点边际电价
B、系统边际电价
称名位单名姓号证考准区地
【参考答案】B
"""

        question = parse_questions(text)[0]

        self.assertEqual(
            question["options"][-1], {"key": "B", "text": "系统边际电价"}
        )

    def test_ignores_real_form_noise_extracted_as_exact_character_sequence(self):
        text = """一、单选题
1、系统边际电价是（）。
A、节点边际电价
B、系统边际电价
称
名
位
单
名
姓
号
证
考
准
区
地
【参考答案】B
"""

        question = parse_questions(text)[0]

        self.assertEqual(
            question["options"][-1], {"key": "B", "text": "系统边际电价"}
        )


class GenerateQuestionsTests(unittest.TestCase):
    @staticmethod
    def _questions_for_paper(_text, paper):
        type_counts = {"single": 100, "multiple": 30, "judgment": 40}
        questions = []
        for question_type, count in type_counts.items():
            for number in range(1, count + 1):
                answer = ["A", "B"] if question_type == "multiple" else ["A"]
                questions.append(
                    {
                        "id": f"paper-{paper}-{question_type}-{number}",
                        "paper": paper,
                        "type": question_type,
                        "number": number,
                        "stem": "题干",
                        "options": [
                            {"key": "A", "text": "甲"},
                            {"key": "B", "text": "乙"},
                        ],
                        "answer": answer,
                    }
                )
        return questions

    def test_main_sorts_papers_validates_and_writes_bank_and_report(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            input_dir = root / "pdfs"
            input_dir.mkdir()
            for paper in [10, 2, 1, 5, 4, 3, 9, 8, 7, 6]:
                (input_dir / f"样卷第{paper}套.pdf").touch()
            output = root / "nested" / "questions.json"
            report = root / "reports" / "import.json"
            seen = []

            def fake_extract(path):
                seen.append(Path(path).name)
                return "extracted"

            with (
                patch.object(extractor, "extract_pdf", side_effect=fake_extract),
                patch.object(
                    extractor,
                    "parse_questions",
                    side_effect=self._questions_for_paper,
                ),
            ):
                result = extractor.main(
                    [
                        "--input",
                        str(input_dir),
                        "--output",
                        str(output),
                        "--report",
                        str(report),
                    ]
                )

            self.assertEqual(result, 0)
            self.assertEqual(
                seen,
                [f"样卷第{paper}套.pdf" for paper in range(1, 11)],
            )
            self.assertEqual(len(json.loads(output.read_text(encoding="utf-8"))), 1700)
            self.assertEqual(
                json.loads(report.read_text(encoding="utf-8")),
                {
                    "paperCount": 10,
                    "questionCount": 1700,
                    "perPaper": {
                        str(paper): {
                            "single": 100,
                            "multiple": 30,
                            "judgment": 40,
                        }
                        for paper in range(1, 11)
                    },
                    "warnings": [],
                },
            )

    def test_main_returns_one_without_writing_an_invalid_bank(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            input_dir = root / "pdfs"
            input_dir.mkdir()
            (input_dir / "样卷第1套.pdf").touch()
            output = root / "questions.json"
            report = root / "report.json"

            with redirect_stdout(io.StringIO()):
                with (
                    patch.object(extractor, "extract_pdf", return_value="extracted"),
                    patch.object(extractor, "parse_questions", return_value=[]),
                ):
                    result = extractor.main(
                        [
                            "--input",
                            str(input_dir),
                            "--output",
                            str(output),
                            "--report",
                            str(report),
                        ]
                    )

            self.assertEqual(result, 1)
            self.assertFalse(output.exists())
            self.assertFalse(report.exists())


if __name__ == "__main__":
    unittest.main()
