"""Exercise real storage and CSV entry points in one disposable Chromium profile."""
import json

from playwright.sync_api import expect

from browser_support import ORIGIN, local_context


def button(page, name):
    return page.get_by_role('button', name=name, exact=True)


def check_vault(context, origin):
    def open_tab():
        page = context.new_page()
        page.goto(origin + '/PromptVault/')
        expect(button(page, 'New prompt')).to_be_visible()
        return page

    def save(page, title):
        button(page, 'New prompt').click()
        page.get_by_label('Title', exact=True).fill(title)
        page.get_by_label('Prompt content', exact=True).fill('Synthetic')
        button(page, 'Save Prompt').click()

    def import_pair(page):
        with page.expect_file_chooser() as chooser:
            button(page, 'Import').click()
        chooser.value.set_files({
            'name': 'pair.csv', 'mimeType': 'text/csv',
            'buffer': b'workflow_name,step_order,prompt_title,prompt_content\nPair,1,Review,Alpha',
        })

    # All three tabs must finish hydration before the first write.
    writer, editor, importer = open_tab(), open_tab(), open_tab()
    save(writer, 'First')
    expect(writer.get_by_label('Title', exact=True)).to_be_hidden()
    save(editor, 'Second')
    expect(editor.get_by_role('alert')).to_contain_text('Another tab')
    expect(editor.get_by_label('Title', exact=True)).to_have_value('Second')

    def backups(page):
        return page.evaluate('''() => Object.fromEntries(
            ['pv_workflows', 'pv_workflow_steps', 'pv_categories', 'pv_prompts']
              .map(key => [key, localStorage.getItem(key)]))''')

    before = backups(writer)
    importer.get_by_title('Workflows', exact=True).click()
    import_pair(importer)
    expect(importer.get_by_role('alert')).to_contain_text('Another tab')
    fresh = open_tab()
    expect(button(fresh, 'First')).to_be_visible()
    for title in ('Second', 'Review'):
        expect(button(fresh, title)).to_have_count(0)
    for key, value in backups(fresh).items():
        assert value == before[key], f'Stale import changed {key}'
    fresh.get_by_title('Workflows', exact=True).click()
    expect(fresh.get_by_text('No workflows yet')).to_be_visible()

    # The same file must succeed from a fresh snapshot and resolve its step.
    import_pair(fresh)
    expect(fresh.get_by_text('Import Successful')).to_be_visible()
    workflow, step, prompts = fresh.evaluate("""() =>
        [JSON.parse(localStorage.pv_workflows), JSON.parse(localStorage.pv_workflow_steps),
         JSON.parse(localStorage.pv_prompts)]""")
    assert len(workflow) == len(step) == 1
    assert workflow[0]['name'] == 'Pair' and step[0]['workflowId'] == workflow[0]['id']
    assert [p['content'] for p in prompts if p['id'] == step[0]['promptId']] == ['Alpha']

    # Simulate missing prompts and a damaged workflow backup. Recovery must
    # export the readable workflow even though its step cannot be resolved.
    fresh.evaluate("""async () => {
        const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('PromptVaultDB')
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
        })
        const tx = db.transaction('promptvault_store', 'readwrite')
        tx.objectStore('promptvault_store').put([], 'pv_prompts')
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve
            tx.onabort = () => reject(tx.error)
        })
        db.close()
        localStorage.pv_prompts = '[]'
        localStorage.pv_workflows = 'invalid'
    }""")
    fresh.reload()
    alert = fresh.get_by_role('alert').filter(has_text='Workflows')
    with fresh.expect_download() as download:
        button(alert, 'Visible JSON').click()
    assert json.loads(download.value.path().read_text()) == workflow


if __name__ == '__main__':
    with local_context() as context:
        check_vault(context, ORIGIN)
