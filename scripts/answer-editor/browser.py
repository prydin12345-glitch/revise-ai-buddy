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
        scope = editor if name == "Maths keyboard" else editor.page.locator('.answer-pad[data-pad-for="' + editor.get_attribute("data-field") + '"]')
        button = scope.get_by_role("button", name=name, exact=True)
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
    keys(a, "Maths keyboard", "Fraction", "1", "Next slot", "Indexed root", "3", "Next slot", "8")
    nested = r"\frac{1}{\sqrt[3]{8}}"
    equation(a, nested)
    keys(a, "Delete", "9", "Undo", "Redo")
    equation(a, nested.replace("8", "9"))
    keys(a, "Delete", "8", "Continue in text")
    a.locator("textarea").last.fill(" cm")
    keys(final, "Maths keyboard", "2", "Power", "x", "Plus", "1")
    equation(final, "2^{x+1}")
    page.keyboard.press("Control+a")
    page.keyboard.press("Control+c")
    keys(b, "Maths keyboard")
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
    keys(last, "Maths keyboard", "Vectors", "Matrix", "Basic", "1", "Next slot", "2", "Next slot", "3", "Next slot", "4")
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
    keys(final, "Maths keyboard")
    final.locator("math-field").wait_for()
    pad = page.get_by_role("group", name="Maths keyboard", exact=True)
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
    keys(final, "Maths keyboard")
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
        keys(final, "Maths keyboard", "Fraction")
        expect(page.get_by_role("button", name="Submit answer")).to_be_disabled()
        expect(final.locator(".answer-notice")).to_be_empty()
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
    expect(page.get_by_role("button", name="Maths keyboard")).to_have_count(0)
    area=field(page, "a:primary").locator('textarea')
    area.fill('Evidence supports the interpretation.')
    page.reload()
    expect(area).to_have_value('Evidence supports the interpretation.')
    print("PASS tablet MathML, annotated HTML, Unicode, immediate draft restore, ordinary prose")
    page.close()



def dock_presses(browser, width, pointer):
    page = new_page(browser, width=width)
    editor = field(page, "a:primary")
    mf = editor.locator("math-field")
    dock = page.locator(".answer-pad")
    cdp = page.context.new_cdp_session(page)
    page.evaluate("""() => {
      window.pressTrace = [];
      for (const event of ['pointerdown','blur','focusout','focusin','pointerup','click','input']) {
        window.addEventListener(event, e => {
          if (e.target.closest?.('.answer-pad, .answer-editor')) {
            pressTrace.push([event, e.pointerType, e.relatedTarget?.tagName]);
          }
        }, true);
      }
      // Stress a real browser focus loss between pointerdown and pointerup.
      // Do not synthesize a click or call MathLive's insertion API.
      window.addEventListener('pointerdown', e => {
        if (window.dropFocus && e.target.closest('.answer-pad')) document.activeElement.blur();
      }, true);
    }""")
    for lose_focus in [False, True]:
        for existing in ["", "x"]:
            for key in ["Power", "Fraction", "Letters"]:
                keys(editor, "Maths keyboard")
                expect(mf).to_be_focused()
                equation(editor, "")
                expect(editor.locator(".answer-surface")).to_have_count(1)
                expect(editor.locator(".answer-notice")).to_be_empty()
                if existing:
                    page.keyboard.type(existing)
                page.evaluate("loss => { window.dropFocus = loss; pressTrace.length = 0 }", lose_focus)
                button = dock.get_by_role("button", name=key, exact=True)
                if pointer == "touch":
                    button.tap()
                elif pointer == "pen" or lose_focus:
                    button.scroll_into_view_if_needed()
                    box = button.bounding_box()
                    x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
                    if pointer == "pen":
                        for event in ["mousePressed", "mouseReleased"]:
                            cdp.send("Input.dispatchMouseEvent", dict(type=event, x=x, y=y, button="left",
                                                                      clickCount=1, pointerType="pen"))
                    else:
                        page.mouse.click(x, y, delay=60)
                else:
                    button.click()
                trace = page.evaluate("pressTrace")
                events = [event for event, device, target in trace]
                assert trace[events.index("pointerdown")][:2] == ["pointerdown", pointer], trace
                assert events.index("pointerup") < events.index("click"), trace
                if lose_focus:
                    assert events.index("blur") < events.index("pointerup") and ["blur", None, None] in trace, trace
                expect(dock).to_have_attribute("data-pad-for", "a:primary")
                if key == "Letters":
                    expect(dock.locator(".pad-keys")).to_have_attribute("data-category", "Letters")
                    keys(editor, "h")
                    equation(editor, existing + "h")
                elif key == "Power":
                    if not existing:
                        keys(editor, "2", "Next slot")
                    keys(editor, "3")
                    equation(editor, (existing or "2") + "^3")
                else:
                    keys(editor, "1", "Next slot", "2")
                    equation(editor, existing + r"\frac12")
                expect(mf).to_be_focused()
                assert mf.evaluate("(el) => el.getBoundingClientRect().bottom <= document.querySelector('.answer-pad').getBoundingClientRect().top")
                page.keyboard.press("Control+a")
                page.keyboard.press("Backspace")
                equation(editor, "")
                keys(editor, "Hide keyboard")
                expect(dock).to_have_count(0)
                expect(editor.locator(".answer-notice")).to_be_empty()
    if pointer == "mouse":
        # Switch before MathLive's deferred native focus from the first key.
        final = field(page, "a:final")
        keys(editor, "Maths keyboard")
        expect(mf).to_be_focused()
        final.locator(".math-toggle").scroll_into_view_if_needed()
        first = dock.get_by_role("button", name="7", exact=True).bounding_box()
        switch = final.locator(".math-toggle").bounding_box()
        for box in [first, switch]:
            page.mouse.click(box["x"] + box["width"]/2, box["y"] + box["height"]/2)
        expect(final.locator("math-field")).to_be_focused()
        page.keyboard.type("9")
        equation(editor, "7")
        equation(final, "9")
        keys(final, "Hide keyboard")
        keys(editor, "Maths keyboard")
        expect(mf).to_be_focused()
        page.keyboard.press("Control+a")
        page.keyboard.press("Backspace")
        equation(editor, "")
        keys(editor, "Hide keyboard")
    # Boundary commands should never tab to another field.
    keys(editor, "Maths keyboard", "Prev slot", "Left", "Right", "Next slot", "Exit structure", "1")
    equation(editor, "1")
    other = field(page, "b:final")
    keys(other, "Maths keyboard", "2")
    expect(dock).to_have_count(1)
    equation(other, "2")
    equation(editor, "1")
    expect(other.locator("math-field")).to_be_focused()
    page.keyboard.press("Escape")
    expect(dock).to_have_count(0)
    keys(other, "Maths keyboard")
    expect(dock).to_be_visible()
    page.locator("article").first.click(position={"x": 6, "y": 8})
    expect(dock).to_have_count(0)
    # The original corner click uses a mouse even on a touch viewport.
    # Reopen an existing expression and press outside before MathLive's
    # deferred focus arrives. Keep the pointer down across that handoff.
    page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
    toggle = editor.locator(".math-toggle").bounding_box()
    corner = page.locator("article").first.bounding_box()
    x, y = corner["x"] + 6, corner["y"] + 8
    page.evaluate("""() => {
      window.outsidePress = null;
      // Touch can keep existing focus until release. It must never acquire
      // new equation focus after the user has pressed outside.
      window.lateEquationFocus = false;
      window.addEventListener('focusin', e => {
        if (window.outsidePress && e.target.matches('math-field')) window.lateEquationFocus = true;
      }, true);
      window.addEventListener('pointerdown', e => {
        if (e.target.closest('article') && !e.target.closest('.answer-editor')) {
          window.outsidePress = [e.pointerType, document.querySelector('.answer-pad')?.dataset.padFor];
        }
      }, true);
    }""")
    opener = page.touchscreen.tap if pointer == "touch" else page.mouse.click
    opener(toggle["x"] + toggle["width"]/2, toggle["y"] + toggle["height"]/2)
    if pointer == "touch":
        cdp.send("Input.dispatchTouchEvent", dict(type="touchStart", touchPoints=[dict(x=x, y=y)]))
    else:
        cdp.send("Input.dispatchMouseEvent", dict(type="mousePressed", x=x, y=y, button="left",
                                                  clickCount=1, pointerType=pointer))
    page.wait_for_timeout(160)
    assert page.evaluate("outsidePress") == [pointer, "a:primary"]
    if pointer == "touch":
        cdp.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
    else:
        cdp.send("Input.dispatchMouseEvent", dict(type="mouseReleased", x=x, y=y, button="left",
                                                  clickCount=1, pointerType=pointer))
    expect(dock).to_have_count(0)
    expect(mf).not_to_be_focused()
    assert not page.evaluate("lateEquationFocus")
    equation(editor, "1")
    equation(other, "2")
    page.close()
    print("PASS", width, pointer, "Power / Fraction / Letters, normal and null blur, empty and existing, navigation")


def physical_navigation(browser):
    page = new_page(browser)
    editor = field(page, "a:primary")
    toggle = editor.get_by_role("button", name="Maths keyboard")
    editor.locator("textarea").focus()
    page.keyboard.press("Tab")
    expect(toggle).to_be_focused()
    page.keyboard.press("Enter")
    mf = editor.locator("math-field")
    expect(mf).to_be_focused()
    page.keyboard.type("x")
    equation(editor, "x")
    page.keyboard.press("Alt+ArrowDown")
    dock = page.locator(".answer-pad")
    expect(dock.get_by_role("button", name="Basic", exact=True)).to_be_focused()
    page.keyboard.press("Tab")
    page.keyboard.press("Space")
    expect(dock.locator(".pad-keys")).to_have_attribute("data-category", "Functions")
    for _ in range(24):
        if page.evaluate("document.activeElement?.getAttribute('aria-label') === 'sin'"):
            break
        page.keyboard.press("Tab")
    expect(dock.get_by_role("button", name="sin", exact=True)).to_be_focused()
    page.keyboard.press("Enter")
    expect(mf).to_be_focused()
    page.keyboard.type("t")
    equation(editor, r"x\sin\left(t\right)")
    page.keyboard.press("Escape")
    expect(dock).to_have_count(0)
    page.close()
    print("PASS physical keyboard only, Tab, category and key activation, Escape")


def key_library(browser):
    page = new_page(browser)
    editor = field(page, "a:primary")
    keys(editor, "Maths keyboard")
    el = editor.locator("math-field")
    dock = page.locator(".answer-pad")
    expect(el).to_be_focused()
    categories = dock.locator(".pad-tabs button").all_text_contents()
    count = 0
    assert "Letters" in categories and len(categories) >= 7
    for index, category in enumerate(categories + ["Letters"]):
        keys(editor, category)
        if index == len(categories):
            keys(editor, "Uppercase letters")
        grid = dock.locator(".pad-keys")
        expect(grid).to_have_attribute("data-category", category)
        for key in grid.locator("button").all():
            name = key.get_attribute("aria-label")
            if name == "Uppercase letters":
                continue
            # Real clicks in each tab. Reset the fixture between independent symbols.
            el.evaluate("el=>{el.setValue(''); el.position=-1}")
            matrix = name.startswith(("Add ", "Remove "))
            if matrix:
                keys(editor, "Matrix")
            key.click()
            expect(dock).to_have_count(1)
            text = el.evaluate("el=>el.value")
            assert text and "#" not in text and not el.evaluate("el=>el.errors.length"), (category, name, text)
            if matrix:
                rows = text.split(r"\\")
                assert len(rows) == {"Add row": 3, "Remove row": 1}.get(name, 2), (name, text)
                columns = {"Add column": 3, "Remove column": 1}.get(name, 2)
                assert all(row.count("&") == columns - 1 for row in rows), (name, text)
                if name.startswith("Add "):
                    keys(editor, "Basic", "7", "Vectors")
                    assert "7" in el.evaluate("el=>el.value")
            count += 1
    print("PASS real button clicks across", len(categories), "categories and", count, "keys")
    page.close()


def graph_equations(browser, practice):
    page = new_page(browser, "?fixture=graph" + ("#practice" if practice else ""), 393 if practice else 820)
    c, d = [field(page, "a:transformation:" + part) for part in ["c", "d"]]
    expect(page.locator('[data-field^="a:transformation:"]')).to_have_count(2)
    expect(page.locator("input[placeholder='Enter your answer...']").first).to_be_visible()
    expect(page.locator('input[type="number"]').first).to_be_visible()
    keys(c, "Maths keyboard", "x", "Power", "2", "Hide keyboard")
    equation(c, "x^2")
    def saved(text):
        raw = ("JSON.parse(localStorage.progress||'{}').session_data?.draft_answers?.a?.text"
               if practice else "JSON.parse(localStorage.rows||'{}').a?.answer_text")
        page.wait_for_function("value => " + raw + " === value", arg=text)
    payload = {"_type": "graph_transformation", "version": 1, "partAnswers": {"c": {"textAnswer": r"\(x^2\)"}}}
    saved(json.dumps(payload, separators=(",", ":")))
    page.evaluate("sessionStorage.clear()")
    page.reload()
    equation(c, "x^2")
    keys(d, "Maths keyboard", "x", "Greater or equal", "0", "Hide keyboard")
    equation(c, "x^2")
    bound = d.locator("math-field").evaluate("el=>el.value")
    assert re.fullmatch(r"x\\geq?\s*0", bound), bound
    payload["partAnswers"]["d"] = {"textAnswer": r"\(" + bound + r"\)"}
    saved(json.dumps(payload, separators=(",", ":")))
    if practice:
        page.get_by_role("button", name="Submit answer").click()
        page.wait_for_function("()=>!!localStorage.calls")
        calls = json.loads(page.evaluate("localStorage.calls"))
        assert len(calls) == 1 and json.loads(calls[0]["answerText"]) == payload and not calls[0].get("answerFormat")
        page.reload()
        expect(c.locator(".katex annotation")).to_have_text("x^2")
        expect(d.locator(".katex annotation")).to_have_text(bound)
    else:
        page.get_by_role("button", name="Submit exam", exact=True).first.click()
        expect(page.get_by_role("heading", name="Review your answers")).to_be_visible()
        expect(page.locator(".katex annotation")).to_have_count(2)
        page.get_by_role("button", name="Ready to submit").click()
        page.get_by_role("button", name="Choose AI marking", exact=True).click()
        page.wait_for_function("()=>!!localStorage.submitted")
        assert json.loads(json.loads(page.evaluate("localStorage.rows"))["a"]["answer_text"]) == payload
        expect(page.locator(".katex annotation")).to_have_count(2)
        assert "x^2" in page.locator(".katex annotation").all_text_contents()
    print("PASS legacy graph equations, autosave, resume, separate parts and review", "practice" if practice else "exam")
    page.close()


def graph_interpretation(browser):
    page = new_page(browser, "?fixture=interpretation#practice")
    editor = field(page, "a:interpretation:line")
    expect(editor).to_be_visible()
    expect(page.locator(".math-toggle")).to_have_count(1)
    expect(page.get_by_role("radio")).to_have_count(2)
    expect(page.locator("input[inputmode=decimal]")).to_have_count(1)
    expect(page.locator('input[placeholder="Enter your answer"]')).to_have_count(2)
    keys(editor, "Maths keyboard", "y", "=", "x", "Hide keyboard")
    equation(editor, "y=x")
    page.close()
    print("PASS graph interpretation equation alongside numeric, description and multiple choice")


def editing(browser):
    page = new_page(browser)
    a, b = field(page, "a:primary"), field(page, "b:primary")
    area = a.locator("textarea")
    area.fill("Working\nI got  cm")
    area.evaluate("el => el.setSelectionRange(14,14)")
    for _ in range(3):
        keys(a, "Maths keyboard")
        expect(a.locator("math-field")).to_have_count(1)
        expect(a.locator(".answer-surface")).to_have_count(1)
        expect(a.locator(".answer-notice")).to_be_empty()
        keys(a, "Hide keyboard")
        expect(a.locator("math-field")).to_have_count(0)
        expect(area).to_have_value("Working\nI got  cm")
        expect(area).to_have_js_property("selectionStart", 14)
    keys(a, "Maths keyboard", "Power", "2", "Next slot", "3")
    equation(a, "2^3")
    keys(a, "Hide keyboard", "Maths keyboard")
    equation(a, "2^3")
    keys(a, "Hide keyboard")
    page.wait_for_function(r"""()=>JSON.parse(localStorage.rows||'{}').a?.answer_text?.includes('Working\nI got \\(2^3\\) cm')""")
    keys(b, "Maths keyboard")
    el = b.locator("math-field")
    # Check the actual LaTeX MathLive emits, including normalisation of
    # operator names and exponents. Every unfilled template stays unscored.
    issues = el.evaluate("""async el => {
      const {layout, pressKey} = await import('/src/components/answer/mathKeys.ts');
      const {emptyTemplate} = await import('/src/components/answer/expressionStatus.ts');
      const issues = [];
      for (const [label,value] of Object.values(layout).flat()) {
        if (value.length > 1 && value.startsWith(':')) continue;
        el.setValue('');
        el.position = -1;
        pressKey(el, value);
        const text = el.value;
        if (!text || text.includes('#') || (text.includes('placeholder') && !emptyTemplate(text)) || el.errors.length)
          issues.push([label,text,el.errors]);
      }
      return issues;
    }""")
    assert not issues, issues
    for tab, key, suffix in [
        ("Basic", "Power", r"^{\placeholder{}}"), ("Basic", "Square", "^2"),
        ("Basic", "Subscript", r"_{\placeholder{}}"), ("Functions", "Factorial", "!"),
        ("Functions", "Degrees", r"^{\circ}"), ("Calculus", "Prime", r"^{\prime}"),
    ]:
        for base in ("", "x", "x+1"):
            el.evaluate("""(el,s)=>{el.setValue(s); el.position=-1; if(s.length>1) el.select()}""", base)
            keys(b, tab, key)
            expected = r"\left(x+1\right)" if base == "x+1" else base or r"\placeholder{}"
            equation(b, expected + suffix)
            if not base:
                page.keyboard.type("2")
                equation(b, "2" + suffix)
    el.evaluate("el=>el.select()")
    page.keyboard.press("Backspace")
    keys(b, "Vectors", "Add row", "Vector", "Letters", "Uppercase letters", "H")
    equation(b, r"\vec{H}")
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    keys(b, "Vectors", "Matrix", "Add row")
    assert el.evaluate("el=>el.value").count("placeholder") == 6
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    keys(b, "Basic", "x", "Plus")
    equation(b, "x+")
    keys(b, "Continue in text")
    field(page, "b:final").locator("textarea").focus()
    expect(b.locator(".answer-notice")).to_contain_text("Incomplete expression")
    page.get_by_role("button", name="Submit exam", exact=True).last.click()
    expect(page.get_by_text("Incomplete expression in Q1(b)", exact=False)).to_be_visible()
    expect(page.get_by_role("button", name="Ready to submit")).to_be_enabled()
    assert page.evaluate("!localStorage.submitted")
    page.close()
    print("PASS toggle without new boxes, insertion point, suffixes, vector, matrix, partial review")


def responsive_dock(browser):
    page = new_page(browser, "?fixture=keyboard#practice", 393)
    a = field(page, "a:primary")
    a.locator("textarea").fill("Dividing by two gives ")
    keys(a, "Maths keyboard", "Fraction", "x", "Plus", "1", "Next slot", "2")
    pad = page.locator(".answer-pad")
    hide = pad.get_by_role("button", name="Hide keyboard")
    for width, height in [(320,568), (568,320), (375,667), (667,375), (393,852), (852,393),
                          (430,932), (932,430), (768,1024), (1024,768), (820,1180), (1180,820), (1366,870)]:
        page.set_viewport_size({"width":width,"height":height})
        page.wait_for_function("""() => {
            const box = s => document.querySelector(s).getBoundingClientRect();
            const f = box('math-field');
            return f.top >= Math.max(0,box('header').bottom) && f.bottom <= box('.answer-pad').top;
        }""")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
        expect(hide).to_be_in_viewport(ratio=1)
        initial = pad.bounding_box()
        if width in (320,393,768,1366):
            for category in ["Functions","Calculus","Letters","Vectors","Symbols","Greek","Basic"]:
                keys(a, category)
                assert pad.bounding_box() == initial
                assert pad.locator("button").evaluate_all("""buttons=>buttons.every(b=>{
                    const face = b.querySelector('.pad-face');
                    return b.offsetHeight >= 44 && b.offsetWidth >= 44 &&
                        (!face || face.getBoundingClientRect().width <= b.offsetWidth) &&
                        !b.querySelector('.katex-error');
                })"""), (width, category)
                expect(hide).to_be_in_viewport(ratio=1)
        equation(a, r"\frac{x+1}{2}")
    # The navigation can be scrolled above the dock even at the end of a short page.
    page.set_viewport_size({"width":320, "height":568})
    submit = page.get_by_role("button", name="Submit answer")
    submit.evaluate("el=>el.scrollIntoView({block:'end'})")
    page.wait_for_function("""()=>[...document.querySelectorAll('button')].some(b=>
        b.innerText==='Submit answer' && b.getBoundingClientRect().bottom<=
        document.querySelector('.answer-pad').getBoundingClientRect().top)""")
    keys(a, "Hide keyboard")
    expect(pad).to_have_count(0)
    page.close()
    print("PASS 13 desktop, phone and tablet sizes, stable height, keycaps, cursor and navigation")


def screenshots(browser):
    directory = os.getenv("EXAMLY_SCREENSHOTS")
    if not directory:
        return
    for width, height, label in [(393,852,"phone"), (768,1024,"tablet"), (1366,870,"desktop")]:
        page = new_page(browser, "?fixture=keyboard#practice", width)
        page.set_viewport_size({"width":width, "height":height})
        work = field(page, "a:primary")
        work.locator("textarea").fill("Dividing by two gives ")
        keys(work, "Maths keyboard", "Fraction", "x", "Plus", "1", "Next slot", "2")
        if label == "tablet":
            keys(work, "Calculus")
        page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(250)
        page.screenshot(path=os.path.join(directory, label + ".png"))
        page.close()



with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or shutil.which("chromium"),args=["--no-sandbox"])
    try:
        for width, pointer in [(1200, "mouse"), (393, "touch"), (820, "pen")]:
            dock_presses(browser, width, pointer)
        physical_navigation(browser)
        key_library(browser)
        graph_equations(browser, False)
        graph_equations(browser, True)
        graph_interpretation(browser)
        editing(browser)
        responsive_dock(browser)
        screenshots(browser)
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
