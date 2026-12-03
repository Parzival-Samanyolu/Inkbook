"""Builds samples/Sample-Practice-Test.pdf: a short original practice test used to try Inkbook.
Usage: python3 tools/make_sample.py [--two-column out.pdf]"""
import sys
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib.utils import simpleSplit

W, H = letter
RW = [
 ("The town council expected the new bike lanes to reduce traffic, but early counts were ______: car trips fell only slightly, while bicycle trips nearly doubled.\nWhich choice completes the text with the most logical and precise word or phrase?",
  ["mixed", "identical", "fabricated", "irrelevant"], "A"),
 ("Marine biologist Lena Ortiz tracked sea otters along two stretches of coast. Where otters were present, kelp forests stayed dense, because otters eat the urchins that graze on kelp. Where otters were absent, urchins multiplied and the kelp thinned.\nWhich choice best states the main idea of the text?",
  ["Sea urchins prefer coasts without kelp.", "Otters indirectly protect kelp forests by limiting urchins.", "Kelp forests grow fastest where urchins are common.", "Ortiz studied otters only on a single stretch of coast."], "B"),
 ("The orchestra's newest member, a cellist from Porto, ______ her first solo performance last spring.\nWhich choice completes the text so that it conforms to the conventions of Standard English?",
  ["give", "giving", "gave", "to give"], "C"),
 ("Researchers once assumed that honeybees learn foraging routes slowly. ______, a recent study found that young bees memorize a route after only two flights.\nWhich choice completes the text with the most logical transition?",
  ["For example", "Similarly", "In addition", "However"], "D"),
]
MATH = [
 ("If 3x + 7 = 22, what is the value of x?", ["3", "5", "7", "15"], "B"),
 ("A rectangle has a length of 12 centimeters and a width of 5 centimeters. What is the length, in centimeters, of a diagonal of the rectangle?", ["13", "17", "60", "169"], "A"),
 ("The function f is defined by f(x) = 2x^2 - 4x + 1. What is the value of f(3)?", None, "7"),
 ("A store sells notebooks for $3 each and pens for $1.50 each. Maya spent exactly $21 and bought 4 notebooks. How many pens did she buy?", ["4", "6", "9", "14"], "B"),
 ("What is the slope of the line that passes through the points (2, 1) and (6, 4)?", None, "3/4, .75"),
 ("Which expression is equivalent to (x + 4)(x - 4)?", ["x^2 - 8", "x^2 - 16", "x^2 + 16", "x^2 - 8x - 16"], "B"),
]

class Doc:
    def __init__(self, path, cols):
        self.c = canvas.Canvas(path, pagesize=letter); self.cols = cols
        self.page = 0; self.new_page()
    def colx(self):
        if self.cols == 1: return 72, W - 144
        gw = (W - 144 - 24) / 2
        return (72 + self.col * (gw + 24), gw)
    def new_page(self):
        if self.page: self.c.showPage()
        self.page += 1; self.col = 0; self.y = H - 80
        self.c.setFont("Helvetica", 8); self.c.drawCentredString(W / 2, 36, str(self.page))
        if self.cols == 2: self.c.setLineWidth(0.5); self.c.line(W / 2, 70, W / 2, H - 70)
    def need(self, h):
        if self.y - h < 70:
            if self.cols == 2 and self.col == 0: self.col = 1; self.y = H - 80
            else: self.new_page()
    def para(self, text, font="Helvetica", size=11, indent=0, lead=15):
        for p in text.split("\n"):
            lines = simpleSplit(p, font, size, self.colx()[1] - indent)
            for ln in lines:
                self.need(lead); x = self.colx()[0]; self.c.setFont(font, size); self.c.drawString(x + indent, self.y, ln); self.y -= lead
            self.y -= 4
    def heading(self, text):
        self.c.setFont("Helvetica-Bold", 16); self.c.drawString(72, self.y, text); self.y -= 28
    def question(self, n, stem, choices):
        self.need(60); x = self.colx()[0]; self.c.setFont("Helvetica-Bold", 12); self.c.drawString(x, self.y, str(n)); self.y -= 18
        self.para(stem)
        if choices:
            for L, t in zip("ABCD", choices):
                self.para(f"{L}) {t}", indent=8)
        self.y -= 16

def build(path, cols):
    d = Doc(path, cols)
    d.heading("Practice Test 1"); d.para("Section 1: Reading and Writing", "Helvetica-Bold", 13)
    d.para("Directions: Each question has a single best answer. Choose it from the options given.")
    d.new_page(); d.para("Module 1", "Helvetica-Bold", 13)
    for i, (s, ch, _) in enumerate(RW, 1): d.question(i, s, ch)
    d.new_page(); d.para("Section 2: Math", "Helvetica-Bold", 13)
    d.para("Directions: Solve each problem. For questions without answer choices, enter your answer.")
    d.para("Module 1", "Helvetica-Bold", 13)
    for i, (s, ch, _) in enumerate(MATH, 1): d.question(i, s, ch)
    d.new_page(); d.heading("Answer Key")
    d.para("Reading and Writing", "Helvetica-Bold", 12)
    for i, (_, _, a) in enumerate(RW, 1): d.para(f"{i}. {a}")
    d.para("Math", "Helvetica-Bold", 12)
    for i, (_, _, a) in enumerate(MATH, 1): d.para(f"{i}. {a}")
    d.c.save()

if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--two-column": build(sys.argv[2], 2)
    else: build("samples/Sample-Practice-Test.pdf", 1)
