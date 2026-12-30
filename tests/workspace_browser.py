"""Smoke check for the production preview. Requires Python Playwright and Chromium."""
import os
from playwright.sync_api import expect

from browser_support import ORIGIN, local_context


def check_search(page):
    search = page.get_by_label('Search prompts')
    sort = page.get_by_label('Sort prompts')
    rows = page.locator('.prompt-row button')
    favorites = page.get_by_title('Show Favorites')
    favorites.click()
    search.fill('Blog Post Outline')
    expect(rows).to_have_count(0)
    count = page.get_by_role('heading', name='All Prompts').locator('span')
    expect(count).to_have_text('0')
    expect(page.get_by_text('No prompts found')).to_be_visible()
    search.press('Enter')
    expect(page.locator('article')).to_be_hidden()
    favorites.click()
    search.fill('a')
    for order, first in [('az', 'Blog Post Outline'), ('za', 'React Component Generator')]:
        sort.select_option(order)
        expect(rows).to_have_count(2)
        expect(count).to_have_text('2')
        expect(rows.first).to_have_accessible_name(first)
        search.press('Enter')
        expect(page.locator('article h1')).to_have_text(first)

    sidebar = page.locator('aside')
    # The collapsed drawer must give space back to the results. A changed
    # toggle alone misses production builds with missing responsive CSS.
    expanded = sidebar.evaluate('el => el.offsetWidth')
    page.get_by_title('Collapse sidebar').click()
    expect(page.get_by_title('Expand sidebar')).to_be_visible()
    page.wait_for_function("width => document.querySelector('aside').offsetWidth < width", arg=expanded)
    page.get_by_title('Expand sidebar').click()
    page.wait_for_function("width => document.querySelector('aside').offsetWidth === width", arg=expanded)
    for label in ('Coding', 'react'):
        sidebar.get_by_text(label, exact=True).click()
        search.fill('Blog Post Outline')
        expect(rows).to_have_count(0)
        page.get_by_role('button', name='Clear search and filters').click()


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


def check_quick_copy(page):
    search = page.get_by_role('searchbox', name='Search prompts')
    reader = page.locator('article')
    for width in (1360, 390):
        page.set_viewport_size({'width': width, 'height': 844})
        page.evaluate("stub('delay')")
        search.fill('React')
        expect(search).to_have_attribute('aria-keyshortcuts', 'Control+Enter Meta+Enter')
        search.dispatch_event('keydown', dict(key='Enter', ctrlKey=True, isComposing=True))
        expect(search).to_be_focused()
        search.press('Control+Enter')
        copy = reader.get_by_role('button', name='Copy prompt', exact=True)
        expect(copy).to_be_focused()
        assert page.evaluate('writes.length') == 1
        assert page.evaluate('writes[0]') == reader.locator('.prompt-text').inner_text()
        if width == 1360:
            search.press('Control+Enter')
            expect(search).to_be_focused()
            assert page.evaluate('writes.length') == 1
        page.evaluate('finishWrite()')
        expect(reader.get_by_role('status')).to_have_text('Prompt copied')

        page.keyboard.press('Control+k')
        expect(search).to_be_focused()
        search.fill('No such result')
        search.press('Control+Enter')
        expect(search).to_be_focused()
        search.fill('a')
        search.press('ArrowDown')
        blog = page.get_by_role('button', name='Blog Post Outline', exact=True)
        if not blog.evaluate('el => el === document.activeElement'):
            page.keyboard.press('ArrowDown')
        expect(blog).to_be_focused()
        page.keyboard.press('Meta+Enter')
        topic = page.get_by_placeholder('Enter topic')
        expect(topic).to_be_focused()
        topic.fill('Synthetic')
        topic.press('Control+k')
        expect(topic).to_be_focused()
        assert page.evaluate('writes.length') == 1
        edit = reader.get_by_role('button', name='Edit', exact=True)
        edit.click()
        title = page.get_by_label('Title', exact=True)
        title.press('Control+k')
        expect(title).to_be_focused()
        title.press('Control+Enter')
        expect(title).to_be_focused()
        assert page.evaluate('writes.length') == 1
        page.keyboard.press('Escape')
        # Closing the editor restores focus on the next animation frame.
        expect(edit).to_be_focused()
        if width == 390:
            topic.press('Escape')
            expect(blog).to_be_focused()
        page.evaluate("stub('deny')")
        blog.press('Control+Enter')
        field = reader.get_by_label('Prompt to copy')
        expect(field).to_be_focused()
        assert 'Synthetic' in field.input_value() == page.evaluate('writes[1]')
        assert field.evaluate('el => !el.selectionStart && el.selectionEnd === el.value.length')
        if width == 390:
            field.press('Escape')
            expect(blog).to_be_focused()
        search.fill('')
        page.evaluate('window.writes = []')


def check_clipboard(page):
    """Exercise shared clipboard actions without accessing the system clipboard."""
    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    page.set_viewport_size({'width': 1360, 'height': 850})
    page.evaluate("""() => {
        window.writes = [];
        window.stub = mode => Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: mode === 'missing' ? undefined : { writeText: text => {
                writes.push(text);
                if (mode === 'deny') return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
                return new Promise((resolve, reject) => {
                    window.finishWrite = resolve;
                    window.rejectWrite = reject;
                });
            }}
        });
    }""")
    check_quick_copy(page)
    page.set_viewport_size({'width': 1360, 'height': 850})
    dialog = page.get_by_role('dialog', name='Clipboard unavailable')
    field = dialog.get_by_role('textbox', name='Text to copy')
    status = page.get_by_role('status').filter(has_text='copied')

    # Only one promise may exist, whichever surface starts first. A blocked
    # command must not queue a second write when the first one settles.
    selection = page.get_by_label('Select Blog Post Outline')
    bulk = page.get_by_title('Copy selected prompts to clipboard')
    reader = page.locator('article').get_by_role('button', name='Copy prompt', exact=True)
    selection.press('Space')
    page.evaluate("stub('delay')")
    for first, blocked, message in [(bulk, reader, '1 prompt copied'), (reader, bulk, 'Prompt copied')]:
        if not selection.is_checked():
            selection.press('Space')
        count = page.evaluate('writes.length')
        first.click()
        expect(blocked).to_have_attribute('aria-disabled', 'true')
        blocked.press('Enter')
        expect(status).to_have_count(0)
        assert page.evaluate('writes.length') == count + 1
        page.evaluate('finishWrite()')
        expect(status).to_have_text(message)
        expect(dialog).to_be_hidden()
        assert page.evaluate('writes.length') == count + 1
    assert page.evaluate('writes[0] !== writes[1]')

    # Dismissal invalidates the retry's UI, even though the write is still live.
    for settle in ('rejectWrite', 'finishWrite'):
        page.evaluate("stub('deny')")
        bulk.click()
        expect(field).to_be_focused()
        page.evaluate("stub('delay')")
        button('Try again').click()
        page.keyboard.press('Escape')
        expect(dialog).to_be_hidden()
        expect(reader).to_have_attribute('aria-disabled', 'true')
        count = page.evaluate('writes.length')
        reader.press('Enter')
        assert page.evaluate('writes.length') == count
        page.evaluate(f'{settle}()')
        expect(reader).to_have_attribute('aria-disabled', 'false')
        expect(reader).to_be_focused()
        expect(dialog).to_be_hidden()
        expect(selection).to_be_checked()
        expect(status).to_have_count(0)

    selection.press('Space')

    def recover(action, confirmation, verify=lambda: None, capture=False):
        page.evaluate("stub('missing')")
        action.click()
        expect(field).to_be_focused()
        expected = field.input_value()
        assert expected
        expect(status).to_have_count(0)
        page.keyboard.press('Escape')
        expect(dialog).to_be_hidden()
        verify()

        page.evaluate("stub('deny')")
        action.click()
        expect(field).to_be_focused()
        assert field.evaluate('(e) => e.selectionStart === 0 && e.selectionEnd === e.value.length')
        assert field.input_value() == expected == page.evaluate('writes.at(-1)')
        expect(status).to_have_count(0)
        if capture and os.getenv('COPY_SCREENSHOT'):
            page.mouse.move(0, 0)
            page.screenshot(path=os.environ['COPY_SCREENSHOT'])

        page.evaluate("stub('delay')")
        count = page.evaluate('writes.length')
        retry = button('Try again').element_handle()
        retry.click()
        retry.evaluate('button => button.click()')
        assert page.evaluate('writes.length') == count + 1
        assert page.evaluate('writes.at(-1)') == expected
        expect(status).to_have_count(0)
        verify()
        page.evaluate('finishWrite()')
        expect(dialog).to_be_hidden()
        expect(status).to_have_text(confirmation)
        return expected

    regular, template = 'React Component Generator', 'Blog Post Outline'
    page.get_by_title('Grid view').click()

    def card(title):
        return page.locator('div.group').filter(has=page.get_by_title(title, exact=True))

    plain = recover(card(regular).get_by_text('Copy', exact=True), 'Prompt copied', capture=True)
    card(regular).get_by_title('Expand Prompt').click()
    preview = page.get_by_role('dialog', name='Prompt preview')
    assert recover(preview.get_by_text('Copy', exact=True), 'Prompt copied') == plain
    expect(preview.get_by_role('button', name='Copy', exact=True)).to_be_focused()
    page.keyboard.press('Escape')

    value = 'Synthetic $& $$ {topic}'
    topic = page.get_by_placeholder('Enter topic...', exact=True)
    for label, message in [('Copy as-is', 'Template copied'), ('Copy with Variables', 'Prompt copied')]:
        card(template).get_by_text('Copy', exact=True).click()
        topic.fill(value)
        output = recover(button(label), message, lambda: expect(topic).to_have_value(value))
        expect(topic).to_be_hidden()
        if label == 'Copy as-is':
            raw = output
            assert '{topic}' in raw and value not in raw
        else:
            assert output == raw.replace('{topic}', value)

    page.get_by_title('List view').click()
    boxes = [page.get_by_label('Select ' + title) for title in (regular, template)]

    def select():
        for box in boxes:
            box.focus()
            box.press('Space')

    def selected():
        for box in boxes:
            expect(box).to_be_checked()

    select()
    combined = recover(page.get_by_title('Copy selected prompts to clipboard'), '2 prompts copied', selected)
    assert combined == f'{regular}\n{plain}\n\n---\n\n{template}\n{raw}'
    for box in boxes:
        expect(box).not_to_be_checked()

    select()
    page.get_by_title('Workflow from selection').click()
    page.get_by_placeholder('Example: Content Publishing Workflow').fill('Synthetic workflow')
    button('Create Workflow').click()
    assert recover(page.get_by_title('Copy prompt content').last, 'Prompt copied') == raw
    button('Run').click()
    button('Next').click()
    topic = page.get_by_placeholder('Enter topic', exact=True)
    value += '\nSecond line'
    topic.fill(value)

    def same_step():
        expect(topic).to_have_value(value)
        expect(page.get_by_text('Step 2 of 2')).to_be_visible()

    assert recover(button('Copy'), 'Step 2 copied', same_step) == raw.replace('{topic}', value)
    same_step()
    button('Copy').click()
    button('Previous').click()
    page.evaluate('finishWrite()')
    expect(page.get_by_text('Step 1 of 2')).to_be_visible()
    expect(status).to_have_count(0)


def check():
    with local_context(has_touch=True, reduced_motion='reduce') as context:
        page = context.new_page()
        page.goto(ORIGIN + '/PromptVault/')
        check_search(page)
        page.reload()
        check_clipboard(page)
        page.reload()
        search = page.get_by_label('Search prompts')
        sort = page.get_by_label('Sort prompts')
        for width in (320, 390):
            page.set_viewport_size({'width': width, 'height': 844})
            expect(search).to_be_visible()
            menu = page.get_by_title('Open menu')
            menu.press('Enter')
            expect(page.get_by_title('Close menu')).to_be_focused()
            expect(page.locator('aside')).to_be_in_viewport(ratio=0.95)
            page.keyboard.press('Escape')
            expect(menu).to_be_focused()
            expect(page.locator('aside')).not_to_be_in_viewport()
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


if __name__ == '__main__':
    check()
