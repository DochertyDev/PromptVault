"""Run against npm run preview with Python Playwright and Chromium."""
from playwright.sync_api import expect

from browser_support import ORIGIN, local_context


def button(scope, name):
    return scope.get_by_role('button', name=name, exact=True)


def check_dialogs(page):
    def pointer(target, **options):
        if page.viewport_size['width'] < 768:
            target.tap(**options)
        else:
            target.click(**options)

    key = page.keyboard.press
    new = button(page, 'New prompt')
    title = page.get_by_label('Title', exact=True)
    rows = page.locator('.prompt-row button')
    if page.viewport_size['width'] < 768:
        menu = button(page, 'Open menu')
        menu.press('Enter')
        page.locator('aside').get_by_title('New prompt').press('Enter')
        expect(title).to_be_focused()
        key('Escape')
        expect(menu).to_be_focused()
    new.press('Enter')
    expect(title).to_be_focused()
    key('Shift+Tab')
    expect(button(page, 'Save Prompt')).to_be_focused()
    key('Tab')
    expect(title).to_be_focused()
    expect(page.get_by_label('Category', exact=True)).to_be_visible()
    button(page, 'Cancel').tap()
    expect(new).to_be_focused()
    expect(rows).to_have_count(2)
    new.press('Enter')
    editor = page.get_by_role('dialog', name='Prompt editor')
    pointer(editor, position={'x': 3, 'y': 3})
    key('Shift+Tab')
    expect(button(editor, 'Save Prompt')).to_be_focused()
    pointer(editor, position={'x': 3, 'y': 3})
    key('Escape')
    expect(new).to_be_focused()
    page.on('dialog', lambda dialog: dialog.accept())
    search = page.get_by_label('Search prompts')
    search.fill('Blog Post')
    search.press('Enter')
    edit = button(page, 'Edit')
    edit.press('Enter')
    category = page.get_by_label('Category', exact=True)
    expect(category).to_have_accessible_description('Writing')
    editor.evaluate("el => el.addEventListener('submit', () => el.dataset.submitted = 'yes')")
    category.press('Enter')
    key('Tab')  # Select a category
    key('Tab')  # Coding
    key('Enter')
    expect(category).to_be_focused()
    expect(category).to_have_accessible_description('Coding')
    expect(editor).not_to_have_attribute('data-submitted', 'yes')
    title.fill('Discard this')
    button(page, 'Cancel').tap()
    expect(edit).to_be_focused()
    expect(page.locator('article h1')).to_have_text('Blog Post Outline')
    edit.press('Enter')
    expect(category).to_have_accessible_description('Writing')
    expect(title).to_have_value('Blog Post Outline')
    key('Escape')
    expect(edit).to_be_focused()

    expand = button(page, 'Expand prompt')
    expand.press('Enter')
    preview = page.get_by_role('dialog', name='Prompt preview')
    button(preview, 'Edit').press('Enter')
    title.fill('Discard this too')
    button(page, 'Cancel').tap()
    expect(button(preview, 'Back to prompt library')).to_be_focused()
    button(preview, 'Edit').press('Enter')
    expect(title).to_have_value('Blog Post Outline')
    button(page, 'Cancel').tap()
    copy = button(preview, 'Copy')
    # Missing clipboard access opens a native recovery dialog above the template.
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: undefined
    })""")
    nested = page.get_by_role('dialog', name='Fill Template Variables')
    heading = nested.get_by_role('heading', name='Fill Template Variables')
    copy.press('Enter')
    pointer(heading)
    key('Shift+Tab')
    expect(button(nested, 'Copy as-is')).to_be_focused()
    pointer(heading)
    key('Tab')
    expect(button(nested, 'Close')).to_be_focused()
    pointer(heading)
    key('Escape')
    expect(copy).to_be_focused()
    for dismiss in ('Escape', 'Cancel'):
        copy.press('Enter')
        expect(nested.get_by_label('topic')).to_be_focused()
        key('Shift+Tab')
        expect(button(nested, 'Close')).to_be_focused()
        key('Shift+Tab')
        expect(button(nested, 'Copy as-is')).to_be_focused()
        key('Tab')
        expect(button(nested, 'Close')).to_be_focused()
        if dismiss == 'Escape':
            topic = nested.get_by_label('topic')
            pointer(topic)
            expect(topic).to_be_focused()
            topic.fill('Synthetic')
            submit = button(nested, 'Copy with Variables')
            pointer(submit)
            recovery = page.get_by_role('dialog', name='Clipboard unavailable')
            expect(recovery.get_by_label('Text to copy')).to_be_focused()
            key('Escape')
            expect(submit).to_be_focused()
            expect(topic).to_have_value('Synthetic')
            key('Escape')
        else:
            button(nested, 'Cancel').tap()
        expect(copy).to_be_focused()
    # A successful asynchronous write also closes just the template.
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: {writeText: () => new Promise(resolve => {
            window.finishWrite = resolve;
        })}
    })""")
    copy.press('Enter')
    nested.get_by_label('topic').fill('Synthetic')
    button(nested, 'Copy with Variables').press('Enter')
    page.evaluate('finishWrite()')
    expect(nested).to_be_hidden()
    expect(copy).to_be_focused()
    key('Escape')
    expect(expand).to_be_focused()

    if page.viewport_size['width'] < 960:
        button(page, 'Back to library').press('Enter')
    new.press('Enter')
    expect(title).to_have_value('')
    expect(page.get_by_label('Prompt content', exact=True)).to_have_value('')
    button(page, 'Cancel').tap()
    expect(new).to_be_focused()

    button(page, 'Grid view').press('Enter')
    if page.viewport_size['width'] < 768:
        # Check before focus or hover can reveal the grid actions.
        for action in ('Edit', 'Delete'):
            control = page.locator('.results').get_by_title(action, exact=True)
            expect(control.locator('..')).to_have_css('opacity', '1')
            control.tap(trial=True)
    search.press('Enter')
    expect(button(preview, 'Back to prompt library')).to_be_focused()
    key('Escape')
    expect(search).to_be_focused()
    card_edit = page.locator('.results').get_by_title('Edit', exact=True)
    for _ in range(12):
        key('Tab')
        if card_edit.evaluate('el => el === document.activeElement'):
            break
    expect(card_edit).to_be_focused()
    expect(card_edit.locator('..')).to_have_css('opacity', '1')
    key('Enter')
    expect(title).to_be_focused()
    key('Escape')
    expect(card_edit).to_be_focused()
    expect(card_edit.locator('..')).to_have_css('opacity', '1')


if __name__ == '__main__':
    for width in (390, 1366):
        with local_context(has_touch=True, reduced_motion='reduce', viewport={'width': width, 'height': 844}) as context:
            page = context.new_page()
            page.goto(ORIGIN + '/PromptVault/')
            check_dialogs(page)
            page.close()
            print('Dialog checks passed at width', width)
