"""Start node scripts/answer-editor/server.mjs, then run with Python Playwright + Chromium."""
import json
import os
import re
import shutil
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:5197/scripts/answer-editor/"
errors = []


def new_page(browser, route="", width=1200):
    mobile = width < 1000
    page = browser.new_page(viewport={"width": width, "height": 844}, is_mobile=mobile,
                            has_touch=mobile, permissions=["clipboard-read", "clipboard-write"])
    page.set_default_timeout(8000)
    page.set_default_navigation_timeout(60000)
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1:5197/") else r.abort())
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(BASE + route)
    page.locator("[data-field]").first.wait_for()
    return page


def field(page, key):
    return page.locator('[data-field="' + key + '"]')


def keys(editor, *names):
    for name in names:
        button = editor.get_by_role("button", name=name, exact=True)
        if editor.page.viewport_size["width"] < 1000:
            button.tap()
        else:
            button.click()


def equation(editor, expected):
    expect(editor.locator("math-field")).to_have_js_property("value", expected)


def paste(editor, data):
    editor.evaluate("""(target, formats)=>{
      const data=new DataTransfer();
      for (const [type,text] of Object.entries(formats)) data.setData(type,text);
      target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data, bubbles:true, cancelable:true,composed:true}));
    }""", data)


def sitting(browser):
    page = new_page(browser)
    a, final, b, last = [field(page, key) for key in ("a:primary", "a:final", "b:primary", "b:final")]
    a.locator("textarea").fill("I found ")
    keys(a, "Equation", "Fraction", "1", "Next slot", "Indexed root", "3", "Next slot", "8")
    nested = r"\frac{1}{\sqrt[3]{8}}"
    equation(a, nested)
    keys(a, "Delete", "9", "Undo", "Redo")
    equation(a, nested.replace("8", "9"))
    keys(a, "Delete", "8", "Text")
    a.locator("textarea").last.fill(" cm")
    keys(final, "Equation", "2", "Power", "x", "Plus", "1")
    equation(final, "2^{x+1}")
    page.keyboard.press("Control+a")
    page.keyboard.press("Control+c")
    keys(b, "Equation")
    expect(b.locator("math-field")).to_be_focused()
    page.keyboard.press("Control+v")
    equation(b, "2^{x+1}")
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    page.keyboard.type("14")
    page.keyboard.press("ArrowLeft")
    page.keyboard.type("2")
    equation(b, "124")
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    keys(b, "Calculus", "Definite integral", "Basic", "2", "Next slot", "1", "Next slot", "x", "Next slot", "x")
    integral = r"\int_1^2x\,\mathrm{d}x"
    equation(b, integral)
    keys(last, "Equation", "Vectors", "Matrix", "Basic", "1", "Next slot", "2", "Next slot", "3", "Next slot", "4")
    matrix = r"\begin{pmatrix}1 & 2\\ 3 & 4\end{pmatrix}"
    equation(last, matrix)
    page.keyboard.press("Enter")
    assert page.evaluate("!localStorage.submitted")
    assert last.locator("math-field").evaluate("el=>!el.menuItems.length && !el.constructor.computeEngine")
    assert not page.get_by_role("button", name=re.compile("solve|evaluate|simplify", re.I)).count()
    page.wait_for_function("()=>JSON.parse(localStorage.rows||'{}').b?.answer_text?.includes('4\\\\end')")
    rows = json.loads(page.evaluate("localStorage.rows"))
    assert rows['a']['answer_text'] == (
        "Working:\nI found \\("+nested+"\\) cm\n\nFinal answer:\n\\(2^{x+1}\\)")
    assert rows['a']['answer_latex'] is None
    assert rows['b']['answer_text'] == "Working:\n\\("+integral+"\\)\n\nFinal answer:\n\\("+matrix+"\\)"
    page.reload()
    for editor, expected in [(a, nested), (final, "2^{x+1}"), (b, integral), (last, matrix)]:
        equation(editor, expected)
    expect(a.locator("textarea").last).to_have_value(" cm")
    page.get_by_role("button", name="Submit exam", exact=True).first.click()
    expect(page.get_by_role("heading", name="Review your answers")).to_be_visible()
    expect(page.locator(".katex .katex-mathml annotation")).to_have_count(4)
    page.get_by_role("button", name="Ready to submit").click()
    expect(page.get_by_text("Balance 2 → -3", exact=False)).to_be_visible()
    page.get_by_role("button", name="Choose AI marking", exact=True).click()
    page.wait_for_function("()=>!!localStorage.submitted")
    assert json.loads(page.evaluate("localStorage.methods")) == ["ai"]
    expect(page.locator(".katex .katex-mathml annotation")).to_have_count(4)
    assert nested in page.locator(".katex annotation").all_text_contents()
    with page.expect_download() as event:
        page.get_by_role("button",name="Download answer with LaTeX").first.click()
    assert event.value.path().read_text() == rows["a"]["answer_text"]
    page.close()
    print("PASS exam entry, edit, copy, independent parts, resume, submission, review")


def submission_layout(browser, width, method):
    page = new_page(browser, width=width)

    def check_layout(step):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, step)
        if os.getenv("EXAMLY_SCREENSHOTS"):
            page.screenshot(path=os.path.join(os.getenv("EXAMLY_SCREENSHOTS"), f"{method}-{width}-{step}.png"))

    work = field(page, "a:primary")
    work.locator("textarea").fill("I converted the length to metres. " * 15)
    result = field(page, "a:final")
    result.locator("textarea").focus()
    paste(result.locator("textarea"), {"text/plain": "x²+π"})
    equation(result, r"x^{2}+\pi")
    page.get_by_role("button", name="Submit exam", exact=True).last.click()
    expect(page.get_by_role("heading", name="Review your answers")).to_be_visible()
    expect(page.get_by_text("Unanswered", exact=True)).to_be_visible()
    expect(page.get_by_text("Offline marking guide", exact=False)).to_have_count(0)
    assert r"x^{2}+\pi" in page.locator(".katex annotation").all_text_contents()
    check_layout("review")
    page.get_by_role("button", name="Edit question 1(a)").click()
    equation(result, r"x^{2}+\pi")
    work.locator("textarea").fill("An edited explanation.")
    page.get_by_role("button", name="Submit exam", exact=True).last.click()
    expect(page.get_by_text("An edited explanation.", exact=True)).to_be_visible()
    page.get_by_role("button", name="Ready to submit").click()
    expect(page.get_by_text("Balance 2 → -3", exact=False)).to_be_visible()
    assert not page.evaluate("localStorage.methods")
    check_layout("methods")
    if method == "ai":
        page.get_by_role("button", name="Choose AI marking", exact=True).click()
        page.wait_for_function("()=>!!localStorage.submitted")
        assert json.loads(page.evaluate("localStorage.methods")) == ["ai"]
    else:
        page.get_by_role("button", name="Choose self-marking", exact=True).click()
        expect(page.get_by_text("Offline marking guide for 1(a)")).to_be_visible()
        expect(page.get_by_text("Unanswered · 0 marks")).to_be_visible()
        expect(page.locator("[data-field]")).to_have_count(0)
        initial = page.evaluate("localStorage.rows")
        page.get_by_role("button", name="Q1(a) · 3 marks").click()
        expect(page.get_by_text("Marks saved")).to_be_visible()
        page.get_by_role("button", name="Save and exit").click()
        expect(page.get_by_text("My exams")).to_be_visible()
        page.reload()
        expect(page.get_by_role("heading", name="Self-marking")).to_be_visible()
        expect(page.get_by_role("button", name="Q1(a) · 3 marks")).to_have_attribute("aria-pressed", "true")
        expect(page.get_by_text("Total 3 / 8")).to_be_visible()
        check_layout("self")
        page.get_by_role("button", name="Finish self-marking").click()
        page.wait_for_function("()=>!!localStorage.submitted")
        assert page.evaluate("localStorage.revision") == "1"
        assert json.loads(page.evaluate("localStorage.marks")) == {"a": 3, "b": 0}
        requests = json.loads(page.evaluate("localStorage.methods"))
        assert requests == ["self", "save_self", "finish_self"], requests
        assert page.evaluate("localStorage.rows") == initial
        assert page.evaluate("localStorage.score") == "3"
    expect(page.get_by_role("button", name="Download answer with LaTeX").first).to_be_visible()
    expect(page.get_by_text("3/4" if method == "self" else "4/4", exact=True)).to_be_visible()
    check_layout("result")
    if method == "self":
        expect(page.get_by_text("Self-marked", exact=True)).to_be_visible()
        expect(page.get_by_text("Balance 2 → -3", exact=False)).to_be_visible()
        page.get_by_role("button", name="Request AI marking").click()
        expect(page.get_by_role("button", name="Request AI marking")).to_have_count(0)
        expect(page.get_by_text("AI marking ·", exact=False)).to_be_visible()
        expect(page.get_by_text("4/4", exact=True)).to_be_visible()
        assert page.evaluate("localStorage.score") == "4"
        assert page.evaluate("localStorage.rows") == initial
        page.reload()
        expect(page.get_by_text("AI marking ·", exact=False)).to_be_visible()
        assert json.loads(page.evaluate("localStorage.methods")) == requests + ["upgrade"]
    page.close()
    print("PASS", width, "px", method, "review, edit, lock and result")


def timed_submission(browser):
    page = new_page(browser, "?fixture=expiry", 393)
    field(page, "a:primary").locator("textarea").fill("Timed answer")
    page.get_by_role("button", name="Submit exam", exact=True).last.click()
    expect(page.get_by_role("heading", name="Review your answers")).to_be_visible()
    choose = page.get_by_role("button", name="Choose AI marking", exact=True)
    expect(choose).to_be_visible()
    assert json.loads(page.evaluate("localStorage.methods")) == ["freeze"]
    initial = page.evaluate("localStorage.rows")
    assert "Timed answer" in initial
    page.reload()
    expect(choose).to_be_visible()
    expect(page.locator("[data-field]")).to_have_count(0)
    assert json.loads(page.evaluate("localStorage.methods")) == ["freeze"]
    choose.click()
    page.wait_for_function("()=>!!localStorage.submitted")
    assert json.loads(page.evaluate("localStorage.methods")) == ["freeze", "ai"]
    assert page.evaluate("localStorage.rows") == initial
    page.close()
    print("PASS expiry during review, locked resume, explicit marking request")


def practice_header(page):
    header = page.locator("header")
    title = header.locator("h1")
    indicator = header.get_by_text("Question 1(a)", exact=True)
    timer = header.get_by_role("timer")
    menu = header.get_by_role("button", name="Question options")
    controls = [title, indicator, timer, menu]
    boxes = []
    for control in controls:
        expect(control).to_be_in_viewport(ratio=1)
        box = control.bounding_box()
        for prior in boxes:
            overlap_x = min(box["x"] + box["width"], prior["x"] + prior["width"]) - max(box["x"], prior["x"])
            overlap_y = min(box["y"] + box["height"], prior["y"] + prior["height"]) - max(box["y"], prior["y"])
            assert overlap_x <= 0 or overlap_y <= 0, (prior, box)
        boxes.append(box)
    assert indicator.evaluate("el => el.scrollWidth <= el.clientWidth")
    if page.viewport_size["width"] < 640:
        assert title.evaluate("el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'")
    print("PASS", page.viewport_size["width"], "px practice title, indicator, timer and menu do not overlap")


def practice_layout(browser, width):
    page = new_page(browser, "?fixture=uuid-math#practice", width)
    practice_header(page)
    assert page.evaluate("!!localStorage.subjectLookup")
    expect(field(page, "a:primary").get_by_label("Working", exact=True)).to_be_visible()
    final = field(page, "a:final")
    expect(final.get_by_label("Final answer", exact=True)).to_be_visible()
    keys(final, "Equation")
    final.locator("math-field").wait_for()
    pad = final.get_by_role("group", name="Equation keyboard")
    hide = pad.get_by_role("button", name="Hide keyboard")
    tabs = pad.get_by_role("button", name="Greek", exact=True).locator("..")
    expect(hide).to_be_in_viewport(ratio=1)
    # Check hit testing before Playwright has a chance to scroll the control into view.
    assert tabs.evaluate("el => el.scrollLeft === 0")
    assert hide.evaluate("""el => {
      const r = el.getBoundingClientRect();
      return [r.left+1, r.right-1].every(x => el.contains(document.elementFromPoint(x, r.top+r.height/2)));
    }""")
    initial_x = hide.bounding_box()["x"]
    keys(final, "Hide keyboard")
    expect(pad).to_have_count(0)
    keys(final, "Equation")
    tabs.evaluate("el => el.scrollLeft = el.scrollWidth")
    if width == 393:
        assert tabs.evaluate("el => el.scrollLeft > 0")
    keys(final, "Greek")
    expect(pad.get_by_role("button", name="Greek", exact=True)).to_have_attribute("aria-pressed", "true")
    keys(final, "alpha")
    equation(final, r"\alpha")
    assert hide.bounding_box()["x"] == initial_x
    expect(hide).to_be_in_viewport(ratio=1)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    keys(final, "Hide keyboard")
    expect(pad).to_have_count(0)
    print("PASS", width, "px UUID Maths, pinned close control, Greek input and no page overflow")
    page.close()


def practice_subjects(browser):
    for fixture, split, looked_up in [
        ("uuid-history", False, True),
        ("uuid-short", False, True),
        ("uuid-context", True, False),
        ("uuid-missing", False, True),
    ]:
        page = new_page(browser, "?fixture=" + fixture + "#practice", 393)
        assert page.evaluate("!!localStorage.subjectLookup") == looked_up, fixture
        expect(field(page, "a:final")).to_have_count(int(split))
        label = "Working" if split else "Your answer"
        expect(field(page, "a:primary").get_by_label(label, exact=True)).to_be_editable()
        page.close()
    print("PASS UUID History, two-mark Maths, saved subject name and missing catalogue fallback")


def practice(browser, mobile):
    page = new_page(browser, "#practice", 390 if mobile else 1200)
    work, final = field(page, "a:primary"), field(page, "a:final")
    if mobile:
        keys(final, "Equation", "Fraction")
        expect(page.get_by_role("button", name="Submit answer")).to_be_disabled()
        expect(final.get_by_role("status").filter(has_text="Unfinished")).to_contain_text("Unfinished")
        keys(final, "1", "Next slot", "2")
        equation(final, r"\frac12")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        expect(final.locator("math-field")).to_be_in_viewport()
        work.locator("textarea").fill("I divided by two")
        result = r"\(\frac12\)"
    else:
        final.locator("textarea").fill("0.5 m")
        result = "0.5 m"
    page.wait_for_function("()=>JSON.parse(localStorage.progress||'{}').session_data?.draft_answers?.a?.finalAnswer===expected".replace('expected', json.dumps(result)))
    page.evaluate("sessionStorage.clear()")
    page.reload()
    if mobile:
        equation(final, r"\frac12")
        expect(work.locator("textarea")).to_have_value("I divided by two")
        page.get_by_role("button", name="Submit answer").click()
    else:
        expect(final.locator("textarea")).to_have_value(result)
        page.get_by_role("button", name="Submit all", exact=True).first.click()
        page.get_by_role("button", name="Submit Quiz", exact=True).click()
    page.wait_for_function("()=>!!localStorage.calls")
    calls = json.loads(page.evaluate("localStorage.calls"))
    assert len(calls) == 1
    assert calls[0]["answerText"] == "Working:\n"+("I divided by two" if mobile else "")+"\n\nFinal answer:\n"+result
    assert calls[0]["workingOut"] == ""
    page.reload()
    if mobile:
        expect(final.locator(".katex annotation")).to_have_text(r"\frac12")
    else:
        expect(final.locator("textarea")).to_have_value(result)
    print("PASS practice autosave, grade, review", "phone equations" if mobile else "desktop final-only text")
    page.close()


def external(browser):
    page = new_page(browser, width=820)
    a, b, c = [field(page, key) for key in ("a:primary", "a:final", "b:primary")]
    for editor, data, expected in [
        (a, {"application/mathml+xml":"<math><mfrac><mn>1</mn><msqrt><mi>x</mi></msqrt></mfrac></math>"},r"\frac{1}{\sqrt{x}}"),
        (b, {"text/html":r'<img onerror="window.bad=1"><math><annotation encoding="application/x-tex">\sqrt[3]{2}</annotation></math>'},r"\sqrt[3]{2}"),
        (c, {"text/plain":"x²+π"},r"x^{2}+\pi")]:
        area = editor.locator("textarea")
        area.focus()
        paste(area, data)
        equation(editor, expected)
    assert not page.evaluate("window.bad")
    page.reload()
    equation(c, r"x^{2}+\pi")
    page.close()
    page = new_page(browser, "#prose")
    expect(page.locator("[data-field$=':final']")).to_have_count(0)
    area=field(page, "a:primary").locator('textarea')
    area.fill('Evidence supports the interpretation.')
    page.reload()
    expect(area).to_have_value('Evidence supports the interpretation.')
    print("PASS tablet MathML, annotated HTML, Unicode, immediate draft restore, ordinary prose")
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or shutil.which("chromium"),args=["--no-sandbox"])
    try:
        for width in [393, 820, 1200]:
            for method in ["self", "ai"]:
                submission_layout(browser, width, method)
        timed_submission(browser)
        practice_layout(browser, 393)
        practice_layout(browser, 1200)
        practice_subjects(browser)
        sitting(browser)
        practice(browser, False)
        practice(browser, True)
        external(browser)
        assert not errors, errors
    finally:
        if errors:
            print(errors)
        browser.close()
