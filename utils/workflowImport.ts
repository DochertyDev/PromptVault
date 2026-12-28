import { Category, Prompt, Workflow, WorkflowStep } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { parseCSV } from './csvImport';

export interface WorkflowImportResult {
  success: boolean;
  workflowsImported: number;
  stepsImported: number;
  promptsCreated: number;
  errors: string[];
  warnings: string[];
}

export function importWorkflowsFromCSV(
  csvContent: string,
  existingWorkflows: Workflow[],
  existingWorkflowSteps: WorkflowStep[],
  existingPrompts: Prompt[],
  existingCategories: Category[]
): {
  workflows: Workflow[];
  workflowSteps: WorkflowStep[];
  prompts: Prompt[];
  categories: Category[];
  result: WorkflowImportResult;
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  const newWorkflows: Workflow[] = [...existingWorkflows];
  const newWorkflowSteps: WorkflowStep[] = [...existingWorkflowSteps];
  const newPrompts: Prompt[] = [...existingPrompts];
  const newCategories: Category[] = [...existingCategories];

  let workflowsImported = 0;
  let stepsImported = 0;
  let promptsCreated = 0;

  try {
    const rows = parseCSV(csvContent);

    if (rows.length === 0) {
      errors.push('CSV file is empty');
      return {
        workflows: newWorkflows,
        workflowSteps: newWorkflowSteps,
        prompts: newPrompts,
        categories: newCategories,
        result: { success: false, workflowsImported: 0, stepsImported: 0, promptsCreated: 0, errors, warnings },
      };
    }

    const headers = rows[0].map((h) => h.toLowerCase().trim());

    const col = (name: string) => headers.indexOf(name);

    const idxWorkflowName = col('workflow_name');
    const idxWorkflowDesc = col('workflow_description');
    const idxStepOrder = col('step_order');
    const idxStepTitleOverride = col('step_title_override');
    const idxStepNotes = col('step_notes');
    const idxPromptId = col('prompt_id');
    const idxPromptTitle = col('prompt_title');
    const idxPromptContent = col('prompt_content');
    const idxPromptTags = col('prompt_tags');
    const idxPromptCategory = col('prompt_category');
    const idxPromptIsTemplate = col('prompt_is_template');
    const idxPromptIsFavorite = col('prompt_is_favorite');

    if (idxWorkflowName === -1 || idxPromptTitle === -1) {
      errors.push('CSV must contain "workflow_name" and "prompt_title" columns. Make sure you are importing a workflow CSV, not a prompt CSV.');
      return {
        workflows: newWorkflows,
        workflowSteps: newWorkflowSteps,
        prompts: newPrompts,
        categories: newCategories,
        result: { success: false, workflowsImported: 0, stepsImported: 0, promptsCreated: 0, errors, warnings },
      };
    }

    // Build lookup maps
    const categoryMap = new Map(newCategories.map((c) => [c.name.toLowerCase(), c.id]));


    // Group rows by workflow_name preserving order
    const workflowRowMap = new Map<string, { desc: string; rows: typeof rows }>();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const workflowName = row[idxWorkflowName]?.trim();
      if (!workflowName) continue;

      if (!workflowRowMap.has(workflowName)) {
        workflowRowMap.set(workflowName, {
          desc: idxWorkflowDesc >= 0 ? row[idxWorkflowDesc]?.trim() || '' : '',
          rows: [],
        });
      }

      workflowRowMap.get(workflowName)!.rows.push(row);
    }

    // Resolve complete definitions before partial references, independent of step order.
    const byTitle = new Map<string, Prompt[]>();
    const indexPrompt = (prompt: Prompt) => {
      const key = prompt.title.toLowerCase();
      if (!byTitle.has(key)) byTitle.set(key, []);
      byTitle.get(key)!.push(prompt);
    };
    existingPrompts.forEach(indexPrompt);

    // CSV IDs only identify prompts within this file. Never install or look up a
    // destination ID from the CSV, and keep distinct source IDs separate.
    const bySource = new Map<string, Prompt[]>();
    const claimed = new Set<string>();
    const resolved = new Map<string[], string>();
    const references = [...workflowRowMap.values()].flatMap(group => group.rows.map(row => {
      const fileId = row[idxPromptId]?.trim();
      const promptTitle = row[idxPromptTitle]?.trim();
      const promptContent = row[idxPromptContent] ?? '';
      const template = row[idxPromptIsTemplate]?.trim().toLowerCase();
      const isTemplate = template === 'true' ? true : template === 'false' ? false : undefined;
      const hasBody = !!promptContent.trim();
      // Resolve all ID definitions before legacy rows, even without template flags.
      // Within each group, explicit settings precede partial references.
      const group = !hasBody ? 4 : fileId ? 0 : 2;
      const priority = group + (isTemplate === undefined ? 1 : 0);
      return { row, fileId, promptTitle, promptContent, isTemplate, hasBody, priority };
    }));

    for (const ref of references.sort((a, b) => a.priority - b.priority)) {
      const { row, fileId, promptTitle, promptContent, isTemplate, hasBody } = ref;
      const location = `Workflow "${row[idxWorkflowName]}" step ${row[idxStepOrder] || '?'}`;
      if (!promptTitle) {
        if (hasBody || row[idxStepOrder]) warnings.push(`${location}: Missing prompt title. Step skipped.`);
        continue;
      }

      const matches = (p: Prompt) => p.title.toLowerCase() === promptTitle.toLowerCase()
        && (!hasBody || p.content === promptContent)
        && (isTemplate === undefined || p.isTemplate === isTemplate);
      const source = fileId ? `id:${fileId}` : JSON.stringify([promptTitle.toLowerCase(), promptContent, isTemplate]);
      const definitions = bySource.get(source) ?? [];
      const known = definitions.filter(matches);
      if (known.length === 1) {
        resolved.set(row, known[0].id);
        continue;
      }

      const candidates = (byTitle.get(promptTitle.toLowerCase()) ?? [])
        .filter(p => matches(p) && (!fileId || !claimed.has(p.id)));
      if (known.length > 1 || (!hasBody && fileId)) {
        warnings.push(`${location}: Missing or ambiguous definition for "${promptTitle}". Step skipped.`);
        continue;
      }
      if (fileId && definitions.length) {
        warnings.push(`${location}: Conflicting prompt_id for "${promptTitle}". Keeping definitions separate.`);
      }

      let prompt = candidates.length === 1 ? candidates[0] : undefined;
      if (candidates.length > 1) {
        if (!hasBody || isTemplate === undefined) {
          warnings.push(`${location}: Ambiguous prompt "${promptTitle}". Step skipped.`);
          continue;
        }
        warnings.push(`${location}: Ambiguous destination for "${promptTitle}". Created a separate prompt.`);
      }
      if (!hasBody) {
        if (!prompt) {
          warnings.push(`${location}: No matching prompt or content for "${promptTitle}". Step skipped.`);
          continue;
        }
        warnings.push(`${location}: Linked "${promptTitle}" by title without content. Verify this step.`);
      }

      if (!prompt) {
        const now = Date.now();
        // Resolve category
        let categoryId = '';
        const categoryName = idxPromptCategory >= 0 ? row[idxPromptCategory]?.trim() : '';
        if (categoryName && categoryName !== 'Uncategorized') {
          const existingCategoryId = categoryMap.get(categoryName.toLowerCase());
          if (existingCategoryId) {
            categoryId = existingCategoryId;
          } else {
            const newCategoryId = uuidv4();
            newCategories.push({ id: newCategoryId, name: categoryName });
            categoryMap.set(categoryName.toLowerCase(), newCategoryId);
            categoryId = newCategoryId;
            warnings.push(`Created new category: "${categoryName}"`);
          }
        }

        // Parse tags
        const tagsStr = idxPromptTags >= 0 ? row[idxPromptTags]?.trim() : '';
        const tags = tagsStr
          ? tagsStr.split(';').map((t) => t.trim()).filter((t) => t.length > 0)
          : [];

        const isFavorite = idxPromptIsFavorite >= 0
          ? row[idxPromptIsFavorite]?.trim().toLowerCase() === 'true'
          : false;

        const newPrompt: Prompt = {
          id: uuidv4(),
          title: promptTitle,
          content: promptContent,
          categoryId,
          tags,
          isFavorite,
          isTemplate: isTemplate ?? false,
          createdAt: now,
          updatedAt: now,
        };

        newPrompts.push(newPrompt);
        indexPrompt(newPrompt);
        prompt = newPrompt;
        promptsCreated++;
      }

      if (hasBody) {
        definitions.push(prompt);
        bySource.set(source, definitions);
        if (fileId) claimed.add(prompt.id);
      }
      resolved.set(row, prompt.id);
    }

    const existingWorkflowNames = new Set(existingWorkflows.map((w) => w.name.toLowerCase()));

    for (const [workflowName, { desc, rows: stepRows }] of workflowRowMap.entries()) {
      const now = Date.now();

      // Warn but still import if a workflow with this name already exists
      if (existingWorkflowNames.has(workflowName.toLowerCase())) {
        warnings.push(`A workflow named "${workflowName}" already exists. Importing as a duplicate.`);
      }

      const newWorkflow: Workflow = {
        id: uuidv4(),
        name: workflowName,
        description: desc,
        createdAt: now,
        updatedAt: now,
      };

      newWorkflows.push(newWorkflow);
      workflowsImported++;

      // Sort step rows by step_order if available
      const sortedStepRows = [...stepRows].sort((a, b) => {
        const orderA = idxStepOrder >= 0 ? parseInt(a[idxStepOrder] || '0', 10) : 0;
        const orderB = idxStepOrder >= 0 ? parseInt(b[idxStepOrder] || '0', 10) : 0;
        return orderA - orderB;
      });

      let stepOrder = 1;

      for (const row of sortedStepRows) {
        const promptId = resolved.get(row);
        if (!promptId) continue;

        const newStep: WorkflowStep = {
          id: uuidv4(),
          workflowId: newWorkflow.id,
          promptId,
          order: stepOrder,
          titleOverride: idxStepTitleOverride >= 0 ? row[idxStepTitleOverride]?.trim() || undefined : undefined,
          notes: idxStepNotes >= 0 ? row[idxStepNotes]?.trim() || undefined : undefined,
        };

        newWorkflowSteps.push(newStep);
        stepsImported++;
        stepOrder++;
      }
    }

    return {
      workflows: newWorkflows,
      workflowSteps: newWorkflowSteps,
      prompts: newPrompts,
      categories: newCategories,
      result: {
        success: errors.length === 0,
        workflowsImported,
        stepsImported,
        promptsCreated,
        errors,
        warnings,
      },
    };
  } catch (error) {
    errors.push(`Failed to parse CSV: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return {
      workflows: newWorkflows,
      workflowSteps: newWorkflowSteps,
      prompts: newPrompts,
      categories: newCategories,
      result: { success: false, workflowsImported: 0, stepsImported: 0, promptsCreated: 0, errors, warnings },
    };
  }
}