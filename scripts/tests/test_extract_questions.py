import unittest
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


if __name__ == "__main__":
    unittest.main()
