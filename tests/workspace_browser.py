"""Optional smoke check for the production preview. Requires Python Playwright and Chromium."""
import os
from playwright.sync_api import expect, sync_playwright


def check():
    origin = f"http://127.0.0.1:{int(os.getenv('PREVIEW_PORT', '4173'))}"
    errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(has_touch=True, reduced_motion='reduce')
        page.on('pageerror', lambda error: errors.append(str(error)))

        def local_only(route):
            if route.request.url.startswith(origin + '/'):
                route.continue_()
            else:
                errors.append(route.request.url)
                route.abort()

        page.route('**/*', local_only)
        page.goto(origin + '/PromptVault/')
        search = page.get_by_label('Search prompts')
        sort = page.get_by_label('Sort prompts')
        for width in (320, 390):
            page.set_viewport_size({'width': width, 'height': 844})
            expect(search).to_be_visible()
            menu = page.get_by_title('Open menu')
            menu.press('Enter')
            expect(page.get_by_title('Close menu')).to_be_focused()
            page.keyboard.press('Escape')
            expect(menu).to_be_focused()
            page.keyboard.press('Control+k')
            expect(search).to_be_focused()
            search.press('ArrowDown')
            expect(page.locator('.prompt-row button').first).to_be_focused()
            page.keyboard.press('ArrowDown')
            expect(page.locator('.prompt-row button').last).to_be_focused()
            page.keyboard.press('ArrowUp')
            page.keyboard.press('ArrowUp')
            expect(search).to_be_focused()
            search.fill('Blog Post Outline')
            rect = search.bounding_box()
            assert rect['width'] > 200
            assert rect['y'] + rect['height'] <= sort.bounding_box()['y']
            assert search.evaluate('(el) => el.scrollWidth <= el.clientWidth')
            expect(page.locator('.prompt-row')).to_have_count(1)
            search.press('Enter')
            back = page.get_by_label('Back to library', exact=True)
            expect(back).to_be_focused()
            page.get_by_placeholder('Enter topic').fill('Synthetic')
            expect(page.locator('.prompt-text mark')).to_have_text('Synthetic')
            edit = page.get_by_role('button', name='Edit', exact=True)
            edit.press('Enter')
            expect(page.get_by_label('Title', exact=True)).to_be_focused()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.keyboard.press('Escape')
            expect(edit).to_be_focused()
            back.tap()
            expect(search).to_be_focused()
            search.press('Escape')
            expect(search).to_have_value('')
            page.get_by_title('Show Favorites').tap()
            expect(page.locator('.prompt-row')).to_have_count(1)
            page.get_by_title('Show Favorites').tap()
        page.set_viewport_size({'width': 1360, 'height': 880})
        search.press('Enter')
        expect(page.get_by_role('article')).to_be_focused()
        rename = page.get_by_label('Rename Writing')
        rename.press('Enter')
        expect(page.get_by_label('Category name', exact=True)).to_be_focused()
        page.keyboard.press('Escape')
        expect(rename).to_be_visible()
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    check()
