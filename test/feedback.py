"""Проверка отзывов в двух раздельных сессиях."""
from uuid import uuid4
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

        admin.goto(url + "/admin")
        admin.fill("[type=password]", password)
        admin.click("#login button")
        admin.wait_for_selector("#manual")
        days = guest.request.get(url + "/api/shop").json()["days"]

        def post(page, route, **body):
            response = page.request.post(url + "/api/" + route, headers={"X-Shop":"pony"}, data=body)
            assert response.ok, response.text()[:120]
            return response.json()

        def issue(day):
            order = post(guest, "order", name="Покупатель", phone="+70000000000", note="Каравай",
                         custom=True, items=[], day=day, time="15:00", consent=True,
                         nonce=str(uuid4()), attempt=secrets.token_hex(32))
            post(admin, "status", id=order["id"], day=day, status="Выдан", load=1, total=2500,
                 paid=2500, memo="")
            return order

        order = issue(days[5]["day"])
        guest.goto(url + "/order#" + order["key"])
        guest.click("#review-edit")
        form = guest.locator("#feedback-form")
        assert not form.locator("[name=consent]").is_checked()
        form.locator("[value='4']").check()
        form.locator("textarea").fill("Пожалуйста, сделайте упаковку поплотнее")
        form.locator("button").click()
        guest.wait_for_selector("#review-remove")
        admin.click('[data-tab="9"]')
        admin.wait_for_selector("#review-list .note")
        assert not admin.locator("[data-decision]").count()

        guest.click("#review-edit")
        form.locator("[value='5']").check()
        form.locator("textarea").fill("Каравай с колосьями стал украшением нашего стола!")
        form.locator("[name=consent]").check()
        form.locator("[name=author]").fill("Вера")
        snapshot(guest, "feedback")
        guest.set_viewport_size({"width":320, "height":740})
        snapshot(guest, "feedback-small")
        form.locator("button").click()
        guest.wait_for_selector(".feedback:has-text('На проверке')")
        snapshot(guest, "feedback-sent")
        admin.click('[data-tab="0"]')
        admin.click('section a[href="#reviews"]')
        admin.wait_for_selector("[data-decision=published]")
        snapshot(admin, "moderation")
        admin.set_viewport_size(phone)
        snapshot(admin, "moderation-mobile")
        admin.click("[data-decision=published]")
        admin.wait_for_selector(".feedback:has-text('На витрине')")
        for i in range(3):
            other = issue(days[i+6]["day"])
            post(guest, "feedback", action="save", key=other["key"], revision=None, score=i+2,
                 author="Тест", text="<script>Тест</script>", consent=True)
            reviews = admin.request.get(url + "/api/admin").json()["reviews"]
            post(admin, "moderate", id=other["id"], revision=reviews[0]["revision"], previous="pending", state="published")

        admin.goto(url + "/#reviews")
        admin.wait_for_selector("#more-posts")
        assert admin.locator(".card-score").count() == 3
        assert admin.locator(".quotes script").count() == 0
        admin.click("#more-posts")
        admin.wait_for_selector(".quotes small:has-text('Вера')")
        assert admin.locator(".card-score").count() == 4
        snapshot(admin, "site-reviews")
        admin.click("#profile-posts")
        assert admin.locator(".card-score").count() == 0
        admin.click("#site-posts")
        admin.wait_for_selector(".card-score")
        guest.click("#review-remove")
        guest.wait_for_selector("#review-edit:has-text('Оставить отзыв')")
        admin.reload()
        admin.wait_for_selector(".card-score")
        assert not admin.locator("#more-posts").is_visible()
        assert not errors, errors
        print("Private feedback, consent, moderation, pagination and withdrawal OK")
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
