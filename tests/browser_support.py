"""Shared production preview and network isolation for browser checks."""
import os
from contextlib import contextmanager

from playwright.sync_api import sync_playwright

ORIGIN = f"http://127.0.0.1:{int(os.getenv('PREVIEW_PORT', '4173'))}"


@contextmanager
def local_context(**options):
    errors = []

    def local_only(route):
        if route.request.url.startswith(ORIGIN + '/'):
            route.continue_()
        else:
            errors.append(route.request.url)
            route.abort()

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        context = browser.new_context(service_workers='block', **options)
        context.route('**/*', local_only)
        context.on('weberror', lambda error: errors.append(str(error.error)))
        try:
            yield context
            assert not errors, errors
        finally:
            browser.close()
