"""Кабинет, дата в карточке и сохранение принятых заказов во время перерыва."""
import os
import secrets
import shutil
from pathlib import Path
from subprocess import Popen, PIPE
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright


def run(url, password):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        desktop = {"width": 1380, "height": 940}
        phone = {"width": 390, "height": 844}
        admin = browser.new_page(viewport=desktop, locale="ru-RU", reduced_motion="reduce")
        guest = browser.new_page(viewport=phone, locale="ru-RU", reduced_motion="reduce")
        errors = []
        for page in [admin, guest]:
            page.set_default_timeout(12000)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("dialog", lambda d: d.accept())

        def snapshot(page, name):
            page.evaluate("document.fonts.ready")
            assert page.evaluate("""() => {
                const d = document.querySelector("dialog")
                return document.body.scrollWidth <= innerWidth && (!d.open || d.scrollWidth <= d.clientWidth + 1)
            }"""), name
            if os.environ.get("SNAPSHOTS"):
                page.screenshot(path=str(Path(os.environ["SNAPSHOTS"]) / (name+".jpg")), quality=91)

        admin.goto(url + "/admin#calendar")
        admin.fill("[type=password]", password)
        admin.click("#login button")
        admin.click("#open-schedule")
        days = admin.request.get(url + "/api/shop").json()["days"]
        admin.click("#weekend")
        admin.fill('[data-week="2"]', "4")
        admin.fill("#pause-from", days[2]["day"])
        admin.fill("#pause-to", days[5]["day"])
        admin.click("#add-break")
        admin.wait_for_selector("[data-undo]")
        snapshot(admin, "week")
        for width in [320, 390]:
            admin.set_viewport_size({"width":width, "height":844})
            snapshot(admin, "week-"+str(width))
        admin.click("#schedule-form [type=submit]")
        admin.wait_for_selector("dialog", state="hidden")
        admin.wait_for_selector(".week-summary .day-off")
        admin.set_viewport_size(desktop)
        snapshot(admin, "planner")
        admin.click('[data-tab="2"]')
        admin.click('[data-product="11"]')
        admin.select_option('[name="kgPerBatch"]', "2")
        admin.click("dialog [type=submit]")
        admin.wait_for_selector("dialog", state="hidden")

        guest.goto(url + "/?item=11")
        guest.wait_for_selector("#ready-date")
        guest.select_option("[name=filling]", index=1)
        guest.fill("[name=guests]", "12")
        guest.fill("[name=text]", "Два банта")
        guest.click("#ready-date")
        guest.wait_for_selector("#ready-calendar [data-day]:enabled")
        snapshot(guest, "choose-day")
        choice = guest.locator("#ready-calendar [data-day]:enabled").first
        day = choice.get_attribute("data-day")
        assert day > days[5]["day"]
        choice.click()
        guest.select_option("[name=weight]", "3")
        assert guest.input_value("[name=text]") == "Два банта"
        assert "Получение" in guest.inner_text("#ready-date")
        guest.click("#add")
        assert guest.get_attribute('[data-slot="'+day+'"]', "aria-pressed") == "true"
        guest.click("#checkout")
        guest.fill("#order [name=name]", "Тест графика")
        guest.fill("#order [name=phone]", "8 000 000-00-00")
        guest.check("#order [name=consent]")
        guest.click("#order [type=submit]")
        guest.wait_for_selector("#track")
        state = admin.request.get(url + "/api/admin").json()
        assert state["orders"][0]["load"] == 2
        assert state["orders"][0]["day"] == day
        admin.goto(url + "/admin#calendar")
        admin.click("#open-schedule")
        admin.fill("#pause-from", day)
        admin.fill("#pause-to", day)
        admin.click("#add-break")
        admin.wait_for_selector(".busy-dates")
        snapshot(admin,"week-busy")
        admin.click("#schedule-form [type=submit]")
        admin.wait_for_selector("dialog", state="hidden")
        state = admin.request.get(url + "/api/admin").json()
        slot = next(d for d in state["days"] if d["day"] == day)
        assert slot["paused"] and slot["free"] == 0 and slot["taken"] == 2
        assert state["orders"][0]["status"] == "Новый"
        guest.goto(url+"/?item=11")
        guest.wait_for_selector("#ready-date")
        guest.set_viewport_size(desktop)
        guest.select_option("[name=filling]", index=1)
        guest.fill("[name=guests]", "12")
        snapshot(guest, "item-calendar")
        guest.click(".dismiss")
        guest.click("#dates")
        guest.wait_for_selector("#earliest")
        snapshot(guest, "free-days")
        guest.click("#earliest")
        guest.click("#showpiece")
        guest.select_option("[name=weight]", "10")
        guest.click('#quantity [data-change="1"]')
        assert "Нет дат" in guest.inner_text("#ready-date")
        guest.click("#add")
        guest.click('#checkout:has-text("Обсудить")')
        assert "× 2" in guest.input_value("#order [name=note]")
        assert not errors, errors
        print("Weekly hours, time off, weight, availability and existing orders OK")
        browser.close()


if __name__ == "__main__":
    Path("data").mkdir(exist_ok=True)
    password = secrets.token_urlsafe(24)
    with TemporaryDirectory(dir="data") as directory:
        env = dict(PATH=os.environ["PATH"], HOST="127.0.0.1", PORT="0",
                   DATA_DIR=directory, ADMIN_PASSWORD=password)
        with Popen(["node", "server.js"], env=env, stdout=PIPE) as server:
            try:
                run("http://127.0.0.1:"+server.stdout.readline().decode().strip().split()[-1], password)
            finally:
                server.terminate()
