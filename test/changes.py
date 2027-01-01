"""Изолированные проверки обрыва соединения, двух вкладок и переноса заказа."""
from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import Popen, PIPE
import os
import secrets
import shutil
from playwright.sync_api import sync_playwright

def run_test(url, password):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, locale='ru-RU', reduced_motion='reduce')
        p = ctx.new_page()
        other = ctx.new_page()
        admin = browser.new_page(viewport={'width': 1300,'height': 905}, locale='ru-RU', reduced_motion='reduce')
        errors = []
        for page in [p, other, admin]:
            page.set_default_timeout(15000)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('dialog',lambda d:d.accept())
        def capture(page, name):
            if 'SNAPSHOTS' in os.environ:
                page.evaluate('document.fonts.ready')
                page.screenshot(path=str(Path(os.environ["SNAPSHOTS"]) / (name+'.jpg')),quality=92)
        def contacts(page):
            page.fill('#order [name=name]','Марина')
            page.fill('#order [name=phone]','8 000 000-00-00')
            page.fill('#order [name=time]','15:00')
            page.check('#order [name=consent]')
        p.goto(url)
        assert p.get_attribute('footer .developer','href')=='https://github.com/ssrjkk'
        p.click('#showpiece')
        p.click('#cut-toggle')
        assert p.get_attribute('#cut-toggle','aria-pressed')=='true'
        p.select_option('#product [name=filling]',index=1)
        assert 'Шоколад' in p.inner_text('.cut-title')
        p.click('#add')
        p.click('[data-slot]')
        p.click('#checkout')
        contacts(p)
        other.goto(url)
        other.wait_for_selector('#bag b:has-text("1")')
        other.click('#bag')
        other.click('#checkout')
        contacts(other)
        calls=[]
        def broken(route):
            response=route.fetch()
            assert response.status==200
            calls.append(1)
            route.abort('failed')
        p.route('**/api/order',broken)
        p.route('**/api/recover',lambda route:route.abort('failed'))
        p.click('#order [type=submit]')
        p.wait_for_selector('#order .error:has-text("Связь")')
        assert p.input_value('#order [name=name]')=='Марина'
        assert 'Марина' not in p.evaluate("sessionStorage.getItem('pony-pending')")
        p.unroute('**/api/recover')
        p.reload()
        p.wait_for_selector('#track')
        assert 'Восстановили' in p.inner_text('dialog')
        assert len(calls)==1
        other.click('#order [type=submit]')
        other.wait_for_selector('#order .error:has-text("другой вкладке")')
        assert other.locator('#track').count()==0
        other.close()
        capture(p,'restore')
        p.click('#track')
        p.wait_for_selector('#change-order')
        print('Connection lost after commit, recovery and stale tab OK')
        p.click('#change-order')
        p.wait_for_selector('#move-calendar [data-day].selected')
        if not p.locator('#move-calendar [data-day]:not([disabled]):not(.selected)').count():
            p.click('#move-calendar [aria-label="Следующий месяц"]')
        p.locator('#move-calendar [data-day]:not([disabled]):not(.selected)').first.click()
        p.fill('#change-form [name=time]','17:30')
        p.fill('#change-form textarea','Хотим встретить гостей чуть позже')
        assert p.evaluate("document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth")
        capture(p,'move-mobile')
        p.click('#change-form [type=submit]')
        p.wait_for_selector('#withdraw-change')
        admin.goto(url+'/admin')
        admin.fill('[type=password]',password)
        admin.click('#login button')
        admin.wait_for_selector('[data-task]:has-text("перенос")')
        assert admin.locator('#results [data-order]').count()==1
        admin.click('[data-task]')
        admin.wait_for_selector('#approve-change')
        capture(admin, 'move-baker')
        admin.click('#approve-change')
        admin.wait_for_selector('dialog #open-room')
        assert admin.input_value('dialog [name=time]')=='17:30'
        admin.click('.dismiss')
        p.click('#reload')
        p.wait_for_selector('#status:has-text("Перенос согласован")')
        assert '17:30' in p.inner_text('#status')
        p.click('#change-order')
        p.click('#cancel-order')
        p.click('#change-form [type=submit]')
        p.wait_for_selector('#withdraw-change')
        admin.click('#refresh')
        admin.click('[data-task]:has-text("отмену")')
        admin.fill('#decision-text','Давайте уточним пожелания в переписке')
        admin.click('#decline-change')
        admin.wait_for_selector('#open-room')
        p.click('#reload')
        p.wait_for_selector('#status:has-text("Условия заказа прежние")')
        p.click('#change-order')
        p.click('#cancel-order')
        p.click('#change-form [type=submit]')
        p.wait_for_selector('#withdraw-change')
        p.click('#withdraw-change')
        p.wait_for_selector('#change-order')
        assert not errors,errors
        print('Date, time, approval, decline and withdrawal OK')
        browser.close()

if __name__ == '__main__':
    Path('data').mkdir(exist_ok=True)
    password=secrets.token_urlsafe(24)
    with TemporaryDirectory(dir='data') as data, Popen(['node','server.js'],env=dict(PATH=os.environ['PATH'],PORT='0',HOST='127.0.0.1',DATA_DIR=data,ADMIN_PASSWORD=password),stdout=PIPE) as server:
        try:
            run_test('http://127.0.0.1:'+server.stdout.readline().decode().strip().split()[-1],password)
        finally:
            server.terminate()
