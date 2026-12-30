<p align="center">
  <a href="https://dochertydev.github.io/PromptVault/">
    <img src="images/apple-touch-icon.png" width="150" alt="PromptVault">
  </a>
</p>

<div align="center">

_Click the icon above to access the app!_

</div>

<h1 align="center">
PromptVault
</h1>

<h2 align="center">A personal vault for managing, organizing, and running your AI prompts.</h2>

<div align="center">


</div>

:star: _Love PromptVault? Give us a star to help other developers discover it!_

<br />

<div align="center">
<img src="images/screenshot.png" alt="PromptVault desktop workspace with the prompt library beside a release notes template and its variable fields" width="800" style="border-radius: 16px; box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.2); transform: perspective(1000px) rotateX(2deg); transition: transform 0.3s ease;">
</div>

***

## 📋 Table of Contents

- [Overview](#-overview)
  - [Features](#features)
- [Quick Start](#-quick-start-local-development)
  - [Prerequisites](#prerequisites)
  - [Setup Instructions](#setup-instructions)
- [Usage](#️-usage)
- [Technologies Used](#️-technologies-used)
- [Security Notes](#-security-notes)
- [Troubleshooting](#-troubleshooting)
- [Contributing](#-contributing)
- [Support the Project](#-support-the-project)
- [Disclaimer](#️-disclaimer)

## 📄 Overview

PromptVault is a client-side web application designed to help users efficiently manage and organize their collection of AI prompts, creative writing snippets, code examples, or any text-based content. Built with a focus on speed and user experience, it provides a centralized and intuitive interface to store, categorize, tag, search, and retrieve your valuable prompts. Your vault stays in your browser. See the storage and offline limits below.

In addition to prompt management, PromptVault supports **Workflows** — a way to bundle multiple prompts into ordered, step-by-step sequences that can be run interactively. This makes it easy to build repeatable AI processes, multi-step content pipelines, and structured prompt chains without leaving the app.

This tool is ideal for developers, writers, marketers, and anyone who frequently uses or collects text prompts and needs a robust system for personal organization without reliance on external services.

### Features

-   **Prompt Management:** Create, edit, and delete prompts with a rich markdown editor.
-   **Template Prompts:** Mark prompts as templates using `{variable}` syntax. PromptVault will detect variables and prompt you to fill them in before copying.
-   **Category Management:** Organize prompts into custom categories for structured access.
-   **Tagging System:** Apply multiple tags to prompts for flexible cross-categorization and discoverability.
-   **Favorites:** Mark important prompts as favorites for quick and easy access.
-   **Advanced Search & Filtering:** Quickly find prompts by searching keywords in title or content, filtering by category, specific tags, or favorite status.
-   **Sorting Options:** Sort prompts by creation date (newest/oldest) or alphabetically (A-Z/Z-A).
-   **Multiple View Modes:** Toggle between grid and list views for personalized browsing experience.
-   **Bulk Actions:** Select multiple prompts to delete, move, tag, export, or bundle into a workflow all at once.
-   **CSV Import & Export:** Export all prompts (or a selected subset) to CSV for backup or sharing. Import prompts from a CSV file with automatic category creation.
-   **Workflows:** Bundle prompts into named, ordered sequences. Run them step-by-step with the interactive Workflow Runner, including template variable filling per step.
-   **Workflow Import & Export:** Export individual workflows or your entire workflow collection as CSV. Re-import previously exported workflows with automatic prompt matching and creation.
-   **Client-Side Persistence:** PromptVault saves prompts, categories, workflows and steps in IndexedDB and keeps a localStorage backup when available.
-   **Copy to Clipboard:** Easily copy prompt content with a single click, with visual confirmation feedback.

## 🚀 Quick Start (Local Development)

To get PromptVault up and running on your local machine, follow these steps.

### Prerequisites

Contributors should run `npx tsc --noEmit`, `node --test tests/markdown.test.mjs`,
and `npm run build` before submitting changes. Pull requests run these checks in
CI using Node.js 22 and the committed dependency lockfile.

-   **Git** (for cloning the repository)
-   **Node.js** (LTS version, 18.x or higher recommended)
-   **npm** (Node Package Manager, usually installed with Node.js) or Yarn

### Setup Instructions

1.  Clone the repository:

    ```sh
    git clone https://github.com/DochertyDev/PromptVault.git
    ```

2.  Navigate to the project directory:

    ```sh
    cd PromptVault
    ```

3.  Install the project dependencies:

    ```sh
    npm install
    ```

4.  Start the development server:

    ```sh
    npm run dev
    ```
    Open the URL printed by Vite, usually `http://localhost:3000/PromptVault/`.

5.  Build for production (optional):

    ```sh
    npm run build
    ```
    This command compiles the application into a production-ready bundle, located in the `dist` directory.

6.  Preview production build (optional):

    ```sh
    npm run preview
    ```
    This will serve the production build locally.

7.  Deploy to GitHub Pages (optional, requires `gh-pages` configuration):

    ```sh
    npm run deploy
    ```

## ⚙️ Usage

### Development validation

To reproduce the pull request checks, use Node.js 22 and Python 3.12.
Run these commands from the repository root with a Python virtual environment active.

```sh
npm ci
npx tsc --noEmit
node --test tests/*.test.mjs
npm test
npm run build
python -m pip install -r tests/browser-requirements.txt
python -m playwright install --only-shell chromium
node tests/run-browser.mjs
```

`npm test` runs the CommonJS suites, including storage. The browser runner starts
and stops a local preview of the production build at `/PromptVault/`. It runs
each `tests/*_browser.py` script in isolation with synthetic data and blocks
third-party requests. Set `PREVIEW_PORT` if port 4173 is occupied or `CHROMIUM`
to use an existing browser executable instead of downloading Chromium.

### Using the library

1.  **Add New Prompts:** Choose **New prompt** in the sidebar or tap **+** on a phone to open the editor. Enter your prompt's title, content (which supports markdown), select a category, and add relevant tags. Enable the **Template** toggle if your prompt contains `{variable}` placeholders.
2.  **Organize with Categories & Tags:** Use the sidebar to create and manage categories. Assign categories and tags to your prompts to keep them organized. Click on tags in the sidebar or on prompt cards to filter by them.
3.  **Search and filter** with Ctrl/⌘ K. Type part of a title, body or tag. Choose a matching category or tag, use the star to filter favorites, or change the sort order. Press Enter to open the first result. In list view, press Ctrl/⌘ Enter to copy the first result or use the arrow keys and Ctrl/⌘ Enter to copy a focused row. Templates focus the first missing variable before copying.
4.  **Read and edit** by choosing a row. On phones, use the back arrow to return to the list. Use **Expand** for a larger preview or switch to grid view for cards.
5.  **Copy prompts** directly from the reading pane. Fill template variables to see the text change before copying, or choose **Copy template** to keep the placeholders.
6.  **Select multiple prompts** with the checkboxes at the left of each row. On desktop, hover or focus the row to reveal them. Use the bottom bar to copy, delete, move, tag, export or create a workflow.
7.  **Transfer prompts** using **Import prompts** or **Export prompts** in the sidebar. These actions use CSV files.

### Working with Workflows

1.  **Switch to Workflows:** Choose **Workflows** in the sidebar. On phones, open the menu first.
2.  **Create a Workflow:** Click **New**, give it a name and optional description, and save. You can also select prompts first in the library and choose **Workflow** in the bulk actions bar to pre-populate steps automatically.
3.  **Manage Steps:** Inside a workflow, use the **Add Prompts** button to add prompts from your vault as steps. Use the up/down arrow controls to reorder steps, or remove any step with the trash icon. Steps are automatically renumbered after any change.
4.  **Run a Workflow:** Click the **Run** button on any workflow card or detail view to open the Workflow Runner. Step through each prompt in sequence. Template steps will ask you to fill in variables before proceeding to the next step. Use the **Copy** button on each step to copy the rendered output — a green confirmation appears on successful copy. On the final step, click **Finish** to close the runner.
5.  **Export & Import Workflows:** Use the **Export** button on a workflow to download it as a CSV, or **Export All** to download every workflow in one file. On the Workflows list page, use the **Import** button to re-import a previously exported workflow CSV. The optional `prompt_id` column links shared steps within one file. Import checks title, exact content and template status before reusing a prompt. Older files still work. Review warnings for title-only links and skipped ambiguous steps.

## 🛠️ Technologies Used

-   **React:** A JavaScript library for building user interfaces.
-   **TypeScript:** A strongly typed superset of JavaScript that compiles to plain JavaScript.
-   **Vite:** A fast frontend build tool that provides a rapid development experience.
-   **Tailwind CSS:** Vite runs Tailwind through PostCSS at build time. The app bundles the Highlight.js GitHub Dark theme and bundles DM Sans locally with system fallbacks. The production build includes both licenses under `licenses/`.
-   **Lucide React:** A collection of beautiful open-source icons.
-   **uuid:** A library for generating unique identifiers.
-   **react-markdown:** A React component to render Markdown.
-   **IndexedDB:** Browser API used for client-side data persistence, providing larger storage capacity and better performance than localStorage.

## 🔒 Security Notes

PromptVault has no vault server or account sync.

-   **Local storage:** IndexedDB is the primary store. PromptVault also copies each collection to localStorage. If a save fails, the latest change may exist only in localStorage. If the backup fails, it may be stale. Follow the recovery banner and download available copies before clearing data or resolving conflicts. Both stores belong to the same browser profile and site origin.
-   **Offline use:** Once the app and vault have loaded, you can search, edit and save prompts and work with workflows in that open tab without a connection, provided browser storage is available. Reloading or reopening may require a connection to fetch the app files. There is no service worker. Remote images in your Markdown and external links may also need a connection.
-   **No Authentication:** Since data is stored locally, there is no user authentication system. Access to your prompts is controlled by access to your local browser profile.
-   **Remote images:** Markdown previews, including the desktop split editor and expanded prompts, can request images from external sites. The plain-text reader displays the image syntax without loading those images.
-   **Browser Security:** The security of your data primarily depends on the security of your web browser and operating system. Ensure your browser is up-to-date and your system is protected.

## ❓ Troubleshooting

The app shows “Loading your vault…” until prompts, categories, workflows and steps
finish loading, so edits cannot overwrite saved records with startup defaults.
Contributors can run storage regressions with `node --test tests/storage.test.cjs`.

This is a client-side, static web application with no complex dependencies or backend. Therefore, extensive troubleshooting is generally not required.

**Issue**: Prompts, categories, or workflows disappear after clearing browser data.
- **Solution**: Clearing site data can erase both IndexedDB and the localStorage backup. Regularly export prompts and workflows as CSV and keep the files outside the browser.

**Issue**: Workflow import fails with an error about missing columns.
- **Solution**: Ensure you are using the **Import** button on the **Workflows** tab, not the prompt Import button in the library. Workflow CSVs and prompt CSVs use different column structures and have separate import flows.

**Issue**: Application does not load correctly or shows a blank screen.
- **Solution**:
    1.  Ensure you have followed the "Setup Instructions" correctly, particularly `npm install` and `npm run dev`.
    2.  Check your browser's developer console for any error messages. These can provide clues about missing files or JavaScript errors.
    3.  Try clearing your browser's cache for the application's URL.

## 🤝 Contributing

<div align="center">
<a href="https://github.com/DochertyDev/PromptVault/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=DochertyDev/PromptVault&max=400&columns=20"  width="100"/>
</a>
</div>

We welcome contributions from the community! If you have suggestions for improvements or new features, feel free to open an issue or submit a pull request. Please ensure your contributions align with the project's client-side, privacy-focused nature.

## 🌟 Support the Project

**Love PromptVault?** Give us a ⭐ on GitHub!

<div align="center">
  <p>
      <img width="800" src="https://api.star-history.com/svg?repos=DochertyDev/PromptVault&type=Date" alt="Star-history">
  </p>
</div>

## ⚠️ Disclaimer

PromptVault is a client-side application designed for personal use. The vault uses IndexedDB and a localStorage backup in your browser. Users are solely responsible for managing their local data, including implementing their own backup strategies for important prompts and workflows. This tool is provided "as is," without warranty of any kind, express or implied, including but not limited to the warranties of merchantability, fitness for a particular purpose, and non-infringement. In no event shall the authors or copyright holders be liable for any claim, damages, or other liability, whether in an action of contract, tort, or otherwise, arising from, out of, or in connection with the software or the use or other dealings in the software.
