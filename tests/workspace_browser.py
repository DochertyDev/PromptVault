"""Optional smoke check for the production preview. Requires Python Playwright and Chromium."""
import os
from playwright.sync_api import expect, sync_playwright


def check_reader(page):
    """Exercise the phone reader using only the bundled sample records."""
    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    search = page.get_by_label('Search prompts')
    search.fill('a')
    rows = page.locator('.prompt-row button')
    expect(rows).to_have_count(2)
    first = rows.first.get_attribute('aria-label')
    rows.last.tap()
    button('Back to library').tap()
    expect(search).to_be_visible()
    expect(rows.last).to_be_focused()
    search.focus()
    expect(search).to_be_focused()
    search.press('Enter')
    expect(page.locator('article h1')).to_have_text(first)
    button('Back to library').tap()
    expect(search).to_be_visible()
    search.fill('')

    button('Show Favorites').tap()
    rows.first.tap()
    button('Favorite').tap()
    button('Clear search and filters').tap()
    expect(search).to_be_visible()
    expect(page.locator('article')).to_be_hidden()

    button('Blog Post Outline').tap()
    topic = page.get_by_placeholder('Enter topic')
    topic.fill('TEST')
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: async text => {
            window.attemptedText = text;
            throw new DOMException('Denied', 'NotAllowedError');
        }}
    })""")
    for action, label, expected, excluded in [
        ('Copy prompt', 'Prompt to copy', 'TEST', '{topic}'),
        ('Copy template', 'Raw template', '{topic}', 'TEST'),
    ]:
        button(action).tap()
        field = page.get_by_role('textbox', name=label, exact=True)
        expect(field).to_be_focused()
        value = field.input_value()
        assert expected in value and excluded not in value
        assert page.evaluate('window.attemptedText') == value
        assert field.evaluate('(el) => el.selectionStart === 0 && el.selectionEnd === el.value.length')
    topic.fill('Updated')
    expect(page.locator('article textarea')).to_have_count(0)
    page.evaluate('delete navigator.clipboard')

    title = page.get_by_label('Title', exact=True)
    close = button('Back to prompt library')
    button('Edit').tap()
    title.fill('Edited title')
    confirmations = []

    def confirm(dialog):
        confirmations.append(dialog.message)
        if len(confirmations) == 3:
            dialog.accept()
        else:
            dialog.dismiss()

    page.on('dialog', confirm)
    close.tap()
    expect(title).to_have_value('Edited title')
    page.keyboard.press('Escape')
    expect(title).to_have_value('Edited title')
    close.tap()
    expect(page.locator('article h1')).to_have_text('Blog Post Outline')
    button('Edit').tap()
    expect(title).to_have_value('Blog Post Outline')
    close.tap()
    button('Edit').tap()
    title.fill('Saved title')
    button('Save Prompt').tap()
    expect(page.locator('article h1')).to_have_text('Saved title')
    assert confirmations == ['Discard unsaved changes?'] * 3
    page.remove_listener('dialog', confirm)
    button('Back to library').tap()
    expect(search).to_be_visible()

    # Markdown image syntax must remain inert while reading or editing plain text.
    button('New prompt').tap()
    title.fill('Image probe')
    page.get_by_label('Prompt content', exact=True).fill('![sample](https://image.invalid/probe.png)')
    button('Save Prompt').tap()
    button('Image probe').tap()
    expect(page.locator('.prompt-text')).to_contain_text('![sample]')
    button('Edit').tap()
    expect(page.get_by_label('Prompt content', exact=True)).to_be_visible()
    close.tap()
    button('Back to library').tap()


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
        check_reader(page)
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
