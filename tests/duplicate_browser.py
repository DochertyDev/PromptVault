"""Run against npm run preview with Python Playwright and Chromium."""
import os
from playwright.sync_api import expect, sync_playwright


def check_duplicate(page):
    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    def records():
        return page.evaluate("JSON.parse(localStorage.pv_prompts)")

    page.goto(f"http://127.0.0.1:{os.getenv('PREVIEW_PORT', '4173')}/PromptVault/")
    raw = '## Outline\n\nWrite **about** {topic}.'
    title = page.get_by_label('Title', exact=True)
    content = page.get_by_label('Prompt content')
    favorite = page.get_by_label('Add to favorites')
    save = button('Save Prompt')
    button('Blog Post Outline').tap()
    button('Edit').tap()
    content.fill(raw)
    favorite.check()
    save.tap()
    expect(title).to_be_hidden()
    original = records()
    source = next(p for p in original if p['title'] == 'Blog Post Outline')
    topic = page.get_by_placeholder('Enter topic')
    topic.fill('Synthetic value')
    duplicate = button('Duplicate')
    expect(duplicate).to_be_visible()
    assert page.locator('article').evaluate('el => el.scrollWidth <= el.clientWidth')
    for dismiss in ('Cancel', 'Escape'):
        duplicate.tap()
        expect(title).to_be_focused()
        expect(title).to_have_value('Copy of Blog Post Outline')
        expect(content).to_have_value(raw)
        expect(page.get_by_label('Category', exact=True)).to_have_accessible_description('Writing')
        expect(page.locator('#prompt-tags')).to_have_value('blog, content, seo')
        expect(page.get_by_label('This is a template')).to_be_checked()
        expect(favorite).not_to_be_checked()
        assert records() == original
        if dismiss == 'Cancel':
            button('Cancel').tap()
        else:
            page.keyboard.press('Escape')
        expect(duplicate).to_be_focused()
        expect(topic).to_have_value('Synthetic value')
        assert records() == original

    duplicate.press('Enter')
    title.fill('New outline')
    save.tap()
    expect(title).to_be_hidden()
    copy, *others = records()
    assert others == original
    assert copy['id'] and copy['id'] not in {p['id'] for p in original}
    assert copy['createdAt'] > source['createdAt']
    assert copy == {**source, 'id': copy['id'], 'title': 'New outline',
                    'createdAt': copy['createdAt'], 'updatedAt': copy['updatedAt'],
                    'isFavorite': False}
    page.reload()
    button('New outline').tap()
    expect(topic).to_have_value('')


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for width in (390, 1366, 320):
            page = browser.new_page(viewport={'width': width, 'height': 844},
                                    has_touch=True, reduced_motion='reduce')
            check_duplicate(page)
            page.close()
            print('Duplicate checks passed at width', width)
        browser.close()
