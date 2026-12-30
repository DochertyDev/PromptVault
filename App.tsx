import React, { useState, useCallback, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import Sidebar from './components/Sidebar';
import PromptCard from './components/PromptCard';
import { CombinedPromptModal } from './components/CombinedPromptModal';
import ImportResultModal from './components/ImportResultModal';
import { TemplateVariableModal } from './components/TemplateVariableModal';
import { BulkActionsBar } from './components/BulkActionsBar';
import { BulkTagsModal } from './components/BulkTagsModal';
import { BulkMoveModal } from './components/BulkMoveModal';
import WorkflowList from './components/WorkflowList';
import WorkflowDetail from './components/WorkflowDetail';
import WorkflowEditorModal from './components/WorkflowEditorModal';
import AddPromptToWorkflowModal from './components/AddPromptToWorkflowModal';
import WorkflowRunnerModal from './components/WorkflowRunnerModal';
import WorkflowImportResultModal from './components/WorkflowImportResultModal';
import useIndexedDB, { commitTogether, type RecoveryFile } from './hooks/useIndexedDB';
import {
  Prompt,
  Category,
  SortOption,
  MainView,
  Workflow,
  WorkflowStep,
  WorkflowStepWithPrompt,
} from './types';
import {
  Plus,
  Search,
  LayoutGrid,
  List as ListIcon,
  Star,
  Braces, FileText,
  XCircle,
  Menu,
} from 'lucide-react';
import { Brand, PromptPane } from './components/PromptPane';
import { v4 as uuidv4 } from 'uuid';
import { generateCSVWithTimestamp, generateCSVWithTimestampForSelected } from './utils/csvExport';
import { importPromptsFromCSV, handleCSVFileUpload, ImportResult } from './utils/csvImport';
import { searchByQuery } from './utils/searchPrompts';

import { exportWorkflowAsCsv, exportAllWorkflowsAsCsv } from './utils/workflowExport';
import { importWorkflowsFromCSV, WorkflowImportResult } from './utils/workflowImport';

const INITIAL_CATEGORIES: Category[] = [
  { id: '1', name: 'Coding' },
  { id: '2', name: 'Writing' },
  { id: '3', name: 'Marketing' },
  { id: '4', name: 'Productivity' },
];

const INITIAL_PROMPTS: Prompt[] = [
  {
    id: '101',
    title: 'React Component Generator',
    content:
      'Create a functional React component using TypeScript and Tailwind CSS. The component should be responsive and accessible. Include interface definitions for props.',
    categoryId: '1',
    tags: ['react', 'typescript', 'frontend'],
    isFavorite: true,
    isTemplate: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: '102',
    title: 'Blog Post Outline',
    content:
      'Write a detailed outline for a blog post about {topic}. Include a catchy title, introduction with a hook, 3 main section headers with bullet points, and a conclusion with a call to action.',
    categoryId: '2',
    tags: ['blog', 'content', 'seo'],
    isFavorite: false,
    isTemplate: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
];

const reindexWorkflowSteps = (steps: WorkflowStep[]): WorkflowStep[] => {
  const groups = new Map<string, WorkflowStep[]>();

  steps.forEach((step) => {
    if (!groups.has(step.workflowId)) {
      groups.set(step.workflowId, []);
    }
    groups.get(step.workflowId)!.push(step);
  });

  return Array.from(groups.values()).flatMap((group) =>
    [...group]
      .sort((a, b) => a.order - b.order)
      .map((step, index) => ({
        ...step,
        order: index + 1,
      }))
  );
};

// Recovery must not join collections or normalize fields through CSV.
function downloadCollection(name: string, { data, label, extension }: RecoveryFile) {
  const link = document.createElement('a');
  const type = extension === 'json' ? 'application/json' : 'text/plain';
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = `promptvault-${name}-${label.split(' ')[0]}.${extension}`.toLowerCase().replaceAll(' ', '-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
const copyKeys = 'Control+Enter Meta+Enter';

const App: React.FC = () => {
  const [categories, setCategories, categoriesLoaded, , , stageCategories, categoriesRecovery] = useIndexedDB<Category[]>('pv_categories', INITIAL_CATEGORIES);
  const [prompts, setPrompts, promptsLoaded, , , stagePrompts, promptsRecovery] = useIndexedDB<Prompt[]>('pv_prompts', INITIAL_PROMPTS);
  const [workflows, setWorkflows, workflowsLoaded, , , stageWorkflows, workflowsRecovery] = useIndexedDB<Workflow[]>('pv_workflows', []);
  const [workflowSteps, , workflowStepsLoaded, , , stageWorkflowSteps, workflowStepsRecovery] = useIndexedDB<WorkflowStep[]>('pv_workflow_steps', []);

  const collections = [
    { ...promptsRecovery, label: 'Prompts' },
    { ...categoriesRecovery, label: 'Categories' },
    { ...workflowsRecovery, label: 'Workflows' },
    { ...workflowStepsRecovery, label: 'Workflow steps' },
  ];
  const storageIssues = collections.filter(collection => collection.problem);
  const showOverlay = storageIssues.some(({ problem }) => problem === 'error' || problem === 'conflict');

  const [mainView, setMainView] = useState<MainView>('prompts');

  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [showImportResult, setShowImportResult] = useState(false);
  const [importedPromptsCount, setImportedPromptsCount] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [workflowImportResult, setWorkflowImportResult] = useState<WorkflowImportResult | null>(null);
  const [showWorkflowImportResult, setShowWorkflowImportResult] = useState(false);
  const workflowFileInputRef = useRef<HTMLInputElement>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const editorTrigger = useRef<HTMLElement | null>(null);
  const closeMenu = () => {
    if (!mobileSidebarOpen) return;
    setMobileSidebarOpen(false);
    requestAnimationFrame(() => menuButton.current?.focus());
  };
  const lastRow = useRef<HTMLButtonElement | null>(null);
  const closeReader = () => {
    setReading(false);
    requestAnimationFrame(() => (lastRow.current?.isConnected ? lastRow.current : search.current)?.focus());
  };

  const copyButton = useRef<HTMLButtonElement>(null);
  const quickCopy = (event: React.KeyboardEvent, id: string, row: HTMLButtonElement | null) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) ||
        event.altKey || event.shiftKey || event.nativeEvent.isComposing) return false;
    event.preventDefault();
    if (event.repeat || copyButton.current?.getAttribute('aria-disabled') === 'true') return true;

    lastRow.current = row;
    // Mount the chosen pane before clicking, within the clipboard user gesture.
    flushSync(() => {
      setActiveId(id);
      setReading(true);
    });
    const button = copyButton.current;
    button?.focus();
    button?.click();
    return true;
  };

  const openPrompt = (id: string, row: HTMLButtonElement | null) => {
    lastRow.current = row;
    setActiveId(id);
    setReading(true);
    requestAnimationFrame(() => {
      const target = window.matchMedia('(max-width: 959px)').matches ? '.pane-back' : '.prompt-pane';
      document.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
    });
  };

  const newPrompt = () => {
    setPromptModalPrompt(null);
    setPromptModalMode('edit');
    editorTrigger.current = document.activeElement as HTMLElement | null;
    setPromptModalOpen(true);
  };
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [sortOption, setSortOption] = useState<SortOption>('newest');

  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [promptModalPrompt, setPromptModalPrompt] = useState<Prompt | null>(null);
  const [promptModalMode, setPromptModalMode] = useState<'view' | 'edit' | 'duplicate'>('view');
  const [selectedPromptIds, setSelectedPromptIds] = useState<Set<string>>(new Set());
  const [showTemplateVariableModal, setShowTemplateVariableModal] = useState(false);
  const [templateToFill, setTemplateFill] = useState<Prompt | null>(null);
  const templateTrigger = useRef<HTMLElement | null>(null);

  // An async copy can settle before React removes inert from the opener.
  useLayoutEffect(() => {
    if (showTemplateVariableModal) return;
    templateTrigger.current?.focus();
    templateTrigger.current = null;
  }, [showTemplateVariableModal]);

  const [showBulkTagsModal, setShowBulkTagsModal] = useState(false);
  const [showBulkMoveModal, setShowBulkMoveModal] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // Mobile sidebar drawer state
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [showWorkflowEditor, setShowWorkflowEditor] = useState(false);
  const [workflowToEdit, setWorkflowToEdit] = useState<Workflow | null>(null);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [showAddPromptToWorkflowModal, setShowAddPromptToWorkflowModal] = useState(false);
  const [workflowIdForPromptAdd, setWorkflowIdForPromptAdd] = useState<string | null>(null);
  const [runningWorkflow, setRunningWorkflow] = useState<Workflow | null>(null);
  const [pendingSelectedPromptIds, setPendingSelectedPromptIds] = useState<string[]>([]);

  const modalOpen = promptModalOpen || showImportResult || showWorkflowImportResult ||
    showTemplateVariableModal || showBulkTagsModal || showBulkMoveModal || showWorkflowEditor ||
    showAddPromptToWorkflowModal || !!runningWorkflow;

  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 767px)');
    const closeDrawer = () => setMobileSidebarOpen(false);
    narrow.addEventListener('change', closeDrawer);
    return () => narrow.removeEventListener('change', closeDrawer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (modalOpen) return;
      if (e.key === 'Escape' && mobileSidebarOpen) {
        closeMenu();
        return;
      }
      if (mainView === 'prompts' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (e.isComposing || (e.target instanceof HTMLElement && e.target !== search.current &&
            (e.target.isContentEditable || e.target.matches('input:read-write, textarea:read-write, select')))) return;
        e.preventDefault();
        setMobileSidebarOpen(false);
        setReading(false);
        requestAnimationFrame(() => search.current?.select());
      }
      if (e.key !== 'Escape') return;
      if (selectedPromptIds.size > 0) {
        setSelectedPromptIds(new Set());
      } else if (reading && window.matchMedia('(max-width: 959px)').matches) {
        closeReader();
      } else if (e.target === search.current) {
        setSearchQuery('');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedPromptIds.size, mobileSidebarOpen, mainView, reading, modalOpen]);

  const promptMap = useMemo(() => {
    return new Map(prompts.map((prompt) => [prompt.id, prompt]));
  }, [prompts]);

  const groupedSearchResults = useMemo(() => {
    return searchByQuery(searchQuery, prompts, categories);
  }, [searchQuery, prompts, categories]);

  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {};

    const relevantPrompts = selectedCategoryId
      ? prompts.filter((p) => {
          if (selectedCategoryId === 'uncategorized') {
            return !p.categoryId || !categories.find((c) => c.id === p.categoryId);
          }
          return p.categoryId === selectedCategoryId;
        })
      : prompts;

    relevantPrompts.forEach((p) => {
      p.tags.forEach((t) => {
        counts[t] = (counts[t] || 0) + 1;
      });
    });

    return counts;
  }, [prompts, selectedCategoryId, categories]);

  const filteredPrompts = useMemo(() => {
    return prompts
      .filter((prompt) => {
        let matchesCategory = true;

        if (selectedCategoryId === 'uncategorized') {
          matchesCategory = !prompt.categoryId || !categories.find((c) => c.id === prompt.categoryId);
        } else if (selectedCategoryId) {
          matchesCategory = prompt.categoryId === selectedCategoryId;
        }

        const matchesTag = selectedTag ? prompt.tags.includes(selectedTag) : true;
        const matchesSearch =
          prompt.title.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
          prompt.content.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
          prompt.tags.some((tag) => tag.toLowerCase().includes(searchQuery.trim().toLowerCase()));
        const matchesFavorite = showFavoritesOnly ? prompt.isFavorite : true;

        return matchesCategory && matchesTag && matchesSearch && matchesFavorite;
      })
      .sort((a, b) => {
        switch (sortOption) {
          case 'newest':
            return b.createdAt - a.createdAt;
          case 'oldest':
            return a.createdAt - b.createdAt;
          case 'az':
            return a.title.localeCompare(b.title);
          case 'za':
            return b.title.localeCompare(a.title);
          default:
            return b.createdAt - a.createdAt;
        }
      });
  }, [prompts, selectedCategoryId, selectedTag, searchQuery, showFavoritesOnly, sortOption, categories]);

  const sortedWorkflows = useMemo(() => {
    return [...workflows].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [workflows]);

  const selectedWorkflow = useMemo(() => {
    if (!selectedWorkflowId) return null;
    return workflows.find((workflow) => workflow.id === selectedWorkflowId) || null;
  }, [selectedWorkflowId, workflows]);

  const selectedWorkflowSteps = useMemo<WorkflowStepWithPrompt[]>(() => {
    if (!selectedWorkflowId) return [];

    return workflowSteps
      .filter((step) => step.workflowId === selectedWorkflowId)
      .sort((a, b) => a.order - b.order)
      .map((step) => {
        const prompt = promptMap.get(step.promptId);
        return prompt ? { step, prompt } : null;
      })
      .filter((item): item is WorkflowStepWithPrompt => item !== null);
  }, [selectedWorkflowId, workflowSteps, promptMap]);

  const active = filteredPrompts.find(p => p.id === activeId) ?? filteredPrompts[0];
  const showReader = reading && active?.id === activeId && viewMode === 'list';

  // A filtered-out or deleted prompt ends mobile reading, even if results later return.
  useEffect(() => {
    if (reading && active?.id !== activeId) setReading(false);
  }, [reading, active?.id, activeId]);

  const getHeaderTitle = () => {
    if (mainView === 'workflows') {
      if (selectedWorkflow) return selectedWorkflow.name;
      return 'Workflows';
    }

    if (selectedCategoryId === 'uncategorized') return 'Uncategorized';
    if (selectedCategoryId) return categories.find((c) => c.id === selectedCategoryId)?.name || 'Unknown Category';
    return 'All Prompts';
  };

  const getHeaderSubtitle = () => {
    if (mainView === 'workflows') {
      if (selectedWorkflow) {
        return `${selectedWorkflowSteps.length} ${selectedWorkflowSteps.length === 1 ? 'step' : 'steps'}`;
      }
      return `${sortedWorkflows.length} ${sortedWorkflows.length === 1 ? 'workflow' : 'workflows'}`;
    }

    return `${filteredPrompts.length} ${filteredPrompts.length === 1 ? 'prompt' : 'prompts'} found`;
  };

  const stageWorkflowTouch = (workflowId: string) =>
    stageWorkflows(
      workflows.map((workflow) =>
        workflow.id === workflowId
          ? { ...workflow, updatedAt: Date.now() }
          : workflow
      )
    );

  const handleAddCategory = (name: string) => {
    return setCategories([...categories, { id: uuidv4(), name }]);
  };

  const handleDeleteCategory = async (id: string) => {
    if (!await commitTogether(
      stageCategories(categories.filter(c => c.id !== id)),
      stagePrompts(prompts.map(p => p.categoryId === id ? { ...p, categoryId: '' } : p)),
    )) return;

    if (selectedCategoryId === id) {
      setSelectedCategoryId(null);
    }
  };

  const handleEditCategory = (id: string, name: string) => {
    return setCategories(categories.map((c) => (c.id === id ? { ...c, name } : c)));
  };

  const saveCategorizedPrompts = (rows: Prompt[], categoryId: string) => {
    if (!categoryId) return setPrompts(rows);
    if (!categories.some(category => category.id === categoryId)) {
      window.alert('This category is unavailable. Choose another category or leave it blank.');
      return Promise.resolve(false);
    }
    return commitTogether(stagePrompts(rows), categoriesRecovery.guard());
  };

  const handleSavePrompt = async (promptData: Omit<Prompt, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
    if (promptData.id && typeof promptData.id === 'string') {
      const latest = prompts.find(p => p.id === promptData.id);
      if (!latest) {
        window.alert('This prompt was deleted. Copy your draft into a new prompt to keep it.');
        return false;
      }
      if (JSON.stringify(latest) !== JSON.stringify(promptModalPrompt) &&
          !window.confirm('This prompt changed. Replace the latest version with your draft?')) return false;
      return saveCategorizedPrompts(
        prompts.map((p) => {
          if (p.id === promptData.id) {
            return {
              id: p.id,
              title: promptData.title,
              content: promptData.content,
              categoryId: promptData.categoryId,
              tags: promptData.tags,
              isFavorite: promptData.isFavorite,
              isTemplate: promptData.isTemplate,
              createdAt: p.createdAt,
              updatedAt: Date.now(),
            };
          }
          return p;
        }), latest.categoryId === promptData.categoryId ? '' : promptData.categoryId
      );
    } else {
      const newPrompt: Prompt = {
        id: uuidv4(),
        title: promptData.title,
        content: promptData.content,
        categoryId: promptData.categoryId,
        tags: promptData.tags,
        isFavorite: promptData.isFavorite,
        isTemplate: promptData.isTemplate,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const saved = await saveCategorizedPrompts([newPrompt, ...prompts], newPrompt.categoryId);
      if (saved) {
        setActiveId(newPrompt.id);
        setReading(false);
        setMainView('prompts');
        handleCategorySelect(null);
        setShowFavoritesOnly(false);
      }
      return saved;
    }
  };

  const deletePrompts = (ids: Set<string>) => commitTogether(
    stagePrompts(prompts.filter(p => !ids.has(p.id))),
    stageWorkflowSteps(reindexWorkflowSteps(workflowSteps.filter(step => !ids.has(step.promptId)))),
  );

  const handleDeletePrompt = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this prompt?')) await deletePrompts(new Set([id]));
  };

  const handleEditPrompt = (prompt: Prompt, mode: 'edit' | 'duplicate' = 'edit') => {
    setPromptModalPrompt(prompt);
    setPromptModalMode(mode);
    editorTrigger.current = document.activeElement as HTMLElement | null;
    setPromptModalOpen(true);
  };

  const handleToggleFavorite = (id: string) => {
    setPrompts(prompts.map((p) => (p.id === id ? { ...p, isFavorite: !p.isFavorite } : p)));
  };

  const handleTagClick = (tag: string | null) => {
    setSelectedTag((current) => (current === tag ? null : tag));
    setSearchQuery('');
  };

  const handleCategorySelect = (id: string | null) => {
    setSelectedCategoryId(id);
    setSelectedTag(null);
    setSearchQuery('');
  };

  const togglePromptSelection = (id: string) => {
    setSelectedPromptIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedPromptIds(new Set());
    setSearchQuery('');
  };

  const handleTemplateRequest = (prompt: Prompt) => {
    templateTrigger.current = document.activeElement as HTMLElement | null;
    setTemplateFill(prompt);
    setShowTemplateVariableModal(true);
  };

  const handleExpandPrompt = (prompt: Prompt) => {
    setPromptModalPrompt(prompt);
    setPromptModalMode('view');
    editorTrigger.current = document.activeElement as HTMLElement | null;
    setPromptModalOpen(true);
  };

  const handleBulkDelete = async () => {
    if (!window.confirm(`Delete ${selectedPromptIds.size} prompt(s)?`)) return;

    if (!await deletePrompts(selectedPromptIds)) return;
    setSelectedPromptIds(new Set());
  };

  const handleBulkMove = async (categoryId: string) => {
    const saved = await saveCategorizedPrompts(
      prompts.map((p) =>
        selectedPromptIds.has(p.id)
          ? { ...p, categoryId, updatedAt: Date.now() }
          : p
      ), categoryId
    );
    if (!saved) return false;
    setSelectedPromptIds(new Set());
    setShowBulkMoveModal(false);
  };

  const handleBulkAddTags = async (tagsToAdd: string[], tagsToRemove: string[]) => {
    const saved = await setPrompts(
      prompts.map((p) => {
        if (selectedPromptIds.has(p.id)) {
          const newTags = [...new Set([...p.tags, ...tagsToAdd])].filter((t) => !tagsToRemove.includes(t));
          return { ...p, tags: newTags, updatedAt: Date.now() };
        }
        return p;
      })
    );
    if (!saved) return false;
    setSelectedPromptIds(new Set());
    return true;
  };

  const getSelectionText = useCallback(() => {
    const selectedPrompts = prompts.filter((p) => selectedPromptIds.has(p.id));
    return selectedPrompts.map((p) => `${p.title}\n${p.content}`).join('\n\n---\n\n');
  }, [prompts, selectedPromptIds]);

  const handleBulkExport = () => {
    try {
      const selectedPrompts = prompts.filter((p) => selectedPromptIds.has(p.id));
      generateCSVWithTimestampForSelected(selectedPrompts, categories);
      setSelectedPromptIds(new Set());
    } catch (error) {
      console.error('Error exporting selected prompts:', error);
      alert('Failed to export selected prompts. Please try again.');
    }
  };

  const getSelectedPromptTags = () => {
    const counts: Record<string, number> = {};

    prompts
      .filter((p) => selectedPromptIds.has(p.id))
      .forEach((p) => {
        p.tags.forEach((t) => {
          counts[t] = (counts[t] || 0) + 1;
        });
      });

    return counts;
  };

  const handleExportCSV = () => {
    try {
      generateCSVWithTimestamp(prompts, categories);
    } catch (error) {
      console.error('Error exporting to CSV:', error);
      alert('Failed to export prompts. Please try again.');
    }
  };

  const handleImportCSV = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const csvContent = await handleCSVFileUpload(file);
      const { prompts: importedPrompts, categories: updatedCategories, result } = importPromptsFromCSV(
        csvContent,
        categories
      );

      const saved = await commitTogether(
        stageCategories(updatedCategories),
        stagePrompts([...prompts, ...importedPrompts]),
      );
      if (!saved) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      setImportResult(result);
      setImportedPromptsCount(importedPrompts.length);
      setShowImportResult(true);
    } catch (error) {
      console.error('Error importing CSV:', error);
      setImportResult({
        success: false,
        promptsImported: 0,
        errors: [`Error reading file: ${error instanceof Error ? error.message : 'Unknown error'}`],
        warnings: [],
      });
      setImportedPromptsCount(0);
      setShowImportResult(true);
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleImportWorkflowCSV = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const csvContent = await handleCSVFileUpload(file);
      const {
        workflows: updatedWorkflows,
        workflowSteps: updatedSteps,
        prompts: updatedPrompts,
        categories: updatedCategories,
        result,
      } = importWorkflowsFromCSV(csvContent, workflows, workflowSteps, prompts, categories);

      const saved = await commitTogether(
        stageWorkflows(updatedWorkflows),
        stageWorkflowSteps(updatedSteps),
        stagePrompts(updatedPrompts),
        stageCategories(updatedCategories),
      );
      if (!saved) {
        if (workflowFileInputRef.current) workflowFileInputRef.current.value = '';
        return;
      }
      setWorkflowImportResult(result);
      setShowWorkflowImportResult(true);
    } catch (error) {
      console.error('Error importing workflow CSV:', error);
      setWorkflowImportResult({
        success: false,
        workflowsImported: 0,
        stepsImported: 0,
        promptsCreated: 0,
        errors: [`Error reading file: ${error instanceof Error ? error.message : 'Unknown error'}`],
        warnings: [],
      });
      setShowWorkflowImportResult(true);
    }

    if (workflowFileInputRef.current) {
      workflowFileInputRef.current.value = '';
    }
  };

  const handleSearchCategorySelect = (categoryId: string) => {
    setMainView('prompts');
    setSelectedCategoryId(categoryId);
    setSelectedTag(null);
    setSearchQuery('');
  };

  const handleSearchTagSelect = (tag: string) => {
    setMainView('prompts');
    setSelectedTag(tag);
    setSearchQuery('');
  };

  const handleOpenCreateWorkflow = (selectedIds: string[] = []) => {
    setWorkflowToEdit(null);
    setPendingSelectedPromptIds(selectedIds);
    setShowWorkflowEditor(true);
  };

  const handleOpenEditWorkflow = (workflow: Workflow) => {
    setWorkflowToEdit(workflow);
    setPendingSelectedPromptIds([]);
    setShowWorkflowEditor(true);
  };

  const handleSaveWorkflow = async (values: { id?: string; name: string; description: string }) => {
    if (values.id) {
      const latest = workflows.find(item => item.id === values.id);
      if (!latest) return window.alert('This workflow was deleted. Copy your draft into a new workflow to keep it.');
      if (JSON.stringify(latest) !== JSON.stringify(workflowToEdit) &&
          !window.confirm('This workflow changed. Replace the latest version with your draft?')) return;
      if (!await setWorkflows((current) =>
        current.map((workflow) =>
          workflow.id === values.id
            ? { ...workflow, name: values.name, description: values.description, updatedAt: Date.now() }
            : workflow
        )
      )) return;
      setShowWorkflowEditor(false);
      setWorkflowToEdit(null);
      return;
    }

    const newWorkflow: Workflow = {
      id: uuidv4(),
      name: values.name,
      description: values.description,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    if (pendingSelectedPromptIds.length > 0) {
      const uniquePromptIds = [...new Set(pendingSelectedPromptIds)];
      const newSteps: WorkflowStep[] = uniquePromptIds.map((promptId, index) => ({
        id: uuidv4(),
        workflowId: newWorkflow.id,
        promptId,
        order: index + 1,
      }));

      if (uniquePromptIds.some(id => !promptMap.has(id))) return;
      if (!await commitTogether(
        stageWorkflows([newWorkflow, ...workflows]),
        stageWorkflowSteps([...workflowSteps, ...newSteps]),
        promptsRecovery.guard(),
      )) return;
      setSelectedPromptIds(new Set());
      setPendingSelectedPromptIds([]);
    } else if (!await setWorkflows([newWorkflow, ...workflows])) return;

    setSelectedWorkflowId(newWorkflow.id);
    setMainView('workflows');
    setShowWorkflowEditor(false);
    setWorkflowToEdit(null);
  };

  const handleDeleteWorkflow = async (workflowId: string) => {
    const workflow = workflows.find((item) => item.id === workflowId);
    const workflowName = workflow?.name || 'this workflow';

    if (!window.confirm(`Delete ${workflowName}?`)) return;

    if (!await commitTogether(
      stageWorkflows(workflows.filter(item => item.id !== workflowId)),
      stageWorkflowSteps(workflowSteps.filter(step => step.workflowId !== workflowId)),
    )) return;

    if (selectedWorkflowId === workflowId) {
      setSelectedWorkflowId(null);
    }
  };

  const handleOpenWorkflow = (workflowId: string) => {
    setSelectedWorkflowId(workflowId);
    setMainView('workflows');
  };

  const handleBackToWorkflowList = () => {
    setSelectedWorkflowId(null);
  };

  const handleOpenAddPromptsModal = (workflowId: string) => {
    setWorkflowIdForPromptAdd(workflowId);
    setShowAddPromptToWorkflowModal(true);
  };

  const handleAddPromptsToWorkflow = async (promptIds: string[]) => {
    if (!workflowIdForPromptAdd || promptIds.length === 0) return;

    if (promptIds.some(id => !promptMap.has(id)) || !workflows.some(w => w.id === workflowIdForPromptAdd)) return;
    const steps = stageWorkflowSteps((current) => {
      const existingForWorkflow = current
        .filter((step) => step.workflowId === workflowIdForPromptAdd)
        .sort((a, b) => a.order - b.order);

      const existingPromptIds = new Set(existingForWorkflow.map((step) => step.promptId));
      const uniquePromptIds = promptIds.filter((promptId) => !existingPromptIds.has(promptId));

      if (uniquePromptIds.length === 0) return current;

      const newSteps: WorkflowStep[] = uniquePromptIds.map((promptId, index) => ({
        id: uuidv4(),
        workflowId: workflowIdForPromptAdd,
        promptId,
        order: existingForWorkflow.length + index + 1,
      }));

      return [...current, ...newSteps];
    });

    if (!await commitTogether(steps, stageWorkflowTouch(workflowIdForPromptAdd), promptsRecovery.guard())) return;
    setShowAddPromptToWorkflowModal(false);
    setWorkflowIdForPromptAdd(null);
  };

  const handleRemoveWorkflowStep = (stepId: string) => {
    const step = workflowSteps.find((item) => item.id === stepId);
    if (!step) return;

    return commitTogether(
      stageWorkflowSteps(reindexWorkflowSteps(workflowSteps.filter(item => item.id !== stepId))),
      stageWorkflowTouch(step.workflowId),
    );
  };

  const handleMoveWorkflowStep = (stepId: string, direction: -1 | 1) => {
    const step = workflowSteps.find((item) => item.id === stepId);
    if (!step) return;

    const steps = stageWorkflowSteps((current) => {
      const workflowOnly = current
        .filter((item) => item.workflowId === step.workflowId)
        .sort((a, b) => a.order - b.order);

      const currentIndex = workflowOnly.findIndex((item) => item.id === stepId);
      const targetIndex = currentIndex + direction;

      if (currentIndex === -1 || targetIndex < 0 || targetIndex >= workflowOnly.length) {
        return current;
      }

      const reordered = [...workflowOnly];
      [reordered[currentIndex], reordered[targetIndex]] = [reordered[targetIndex], reordered[currentIndex]];

      const reindexed = reordered.map((item, index) => ({
        ...item,
        order: index + 1,
      }));

      return [...current.filter((item) => item.workflowId !== step.workflowId), ...reindexed];
    });

    return commitTogether(steps, stageWorkflowTouch(step.workflowId));
  };

  const handleRunWorkflow = (workflow: Workflow) => {
    setRunningWorkflow(workflow);
  };

  const handleExportWorkflow = (workflow: Workflow) => {
    try {
      exportWorkflowAsCsv(workflow, workflowSteps, prompts, categories);
    } catch (error) {
      console.error('Error exporting workflow:', error);
      alert('Failed to export workflow. Please try again.');
    }
  };

  const handleExportAllWorkflows = () => {
    try {
      exportAllWorkflowsAsCsv(workflows, workflowSteps, prompts, categories);
    } catch (error) {
      console.error('Error exporting workflows:', error);
      alert('Failed to export workflows. Please try again.');
    }
  };

  if (!categoriesLoaded || !promptsLoaded || !workflowsLoaded || !workflowStepsLoaded) {
    return (
      <div role="status" className="min-h-screen flex items-center justify-center bg-black text-zinc-400">
        Loading your vault…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-black text-zinc-100">
      <Sidebar
        disabled={modalOpen}
        categories={categories}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={id => {
          setReading(false);
          setMainView('prompts');
          handleCategorySelect(id);
          if (id === null) setShowFavoritesOnly(false);
        }}
        onNew={newPrompt}
        workflows={mainView === 'workflows'}
        onWorkflows={() => { setMainView('workflows'); setReading(false); }}
        onImport={() => fileInputRef.current?.click()}
        onExport={handleExportCSV}
        onAddCategory={handleAddCategory}
        onDeleteCategory={handleDeleteCategory}
        onEditCategory={handleEditCategory}
        tagCounts={tagCounts}
        selectedTag={selectedTag}
        onSelectTag={tag => { setReading(false); setMainView('prompts'); handleTagClick(tag); }}
        isCollapsed={sidebarCollapsed && !mobileSidebarOpen}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        isMobileOpen={mobileSidebarOpen}
        onMobileClose={closeMenu}
      />

      {/* Main content — desktop accounts for sidebar width; mobile fills full width */}
      <main inert={mobileSidebarOpen} className={`flex-1 min-w-0 ${
        sidebarCollapsed ? 'md:ml-16' : 'md:ml-64'
      } ${mainView === 'prompts' ? 'library-main' : 'p-4 md:p-8 pb-32'}`}>

        {storageIssues.length > 0 && (
          <section aria-label="Vault recovery" className={showOverlay ?
            'fixed top-3 left-1/2 -translate-x-1/2 z-[100] w-[94%] max-w-lg max-h-[70vh] overflow-auto' : 'max-h-[35dvh] overflow-auto p-3'}>
            {storageIssues.map(({ label, problem, reload, retry, files }) => {
              if (!problem) return null;
              const degraded = problem === 'pending' || problem === 'primary';
              const message = {
                pending: 'Only the browser backup has the latest changes. Retry to save them to IndexedDB.',
                primary: 'Saved in IndexedDB. The browser backup is missing or out of date.',
                unverified: 'Read-only. We can’t verify the latest copy. Export any available data, check browser storage and retry.',
                conflict: 'Another tab changed this collection. Your change wasn’t saved. Reload and try again.',
                error: 'Changes weren’t saved. Export before reloading, then try again. Open prompt drafts stay in the editor.',
              }[problem];
              return (
                <div key={label} role="alert"
                  className="rounded-xl bg-zinc-900 border border-amber-400 p-4 shadow-xl text-sm mb-4">
                  <p><strong className="text-amber-300">{label}</strong> · {message}</p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <button className="rounded-lg bg-accent text-black font-medium px-3 py-2"
                      onClick={degraded ? retry : reload}>
                      {degraded ? 'Retry save' : problem === 'unverified' ? 'Retry loading' : 'Reload latest'}
                    </button>
                    {files.map(file => (
                      <button key={file.label} className="px-2 text-zinc-100 underline"
                        onClick={() => downloadCollection(label, file)}>
                        {file.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {collections.some(c => !c.problem && c.files.length) && (
              <details className="bg-zinc-900 rounded-xl p-3 mb-4 text-sm">
                <summary className="cursor-pointer">Export other saved collections</summary>
                {collections.filter(c => !c.problem && c.files.length).map(({ label, files }) => (
                  <button key={label} className="p-2 underline" onClick={() => downloadCollection(label, files[0])}>
                    {label} JSON
                  </button>
                ))}
              </details>
            )}
          </section>
        )}

        <input ref={fileInputRef} type="file" accept=".csv" onChange={handleImportCSV} hidden />
        {mainView === 'prompts' ? (
          <div inert={modalOpen || mobileSidebarOpen} className={`workspace ${viewMode} ${showReader ? 'reading' : ''} ${selectedPromptIds.size ? 'selecting' : ''}`}>
            <section className="prompt-index" aria-label="Prompt library">
              <div className="flex items-center justify-between md:hidden mb-3">
                <button className="tool" ref={menuButton} aria-expanded={mobileSidebarOpen} onClick={() => setMobileSidebarOpen(true)} title="Open menu"><Menu /></button>
                <Brand />
                <button className="tool primary" title="New prompt" onClick={newPrompt}><Plus /></button>
              </div>
              <label className="search-row">
                <Search size={18} />
                <input type="search" ref={search} placeholder="Search prompts" aria-label="Search prompts"
                  aria-keyshortcuts={viewMode === 'list' && active ? copyKeys : undefined}
                  aria-description={viewMode === 'list' && active ? 'Control or Command plus Enter copies the first result.' : undefined}
                  value={searchQuery}
                  onChange={e => { setActiveId(null); setReading(false); setSearchQuery(e.target.value); }}
                  onKeyDown={e => {
                    if (e.nativeEvent.isComposing) return;
                    const firstMatch = filteredPrompts[0];
                    if (e.key === 'Enter' && firstMatch) {
                      if (viewMode === 'grid') {
                        // Otherwise Enter also activates the newly focused preview close button.
                        e.preventDefault();
                        handleExpandPrompt(firstMatch);
                      } else if (!quickCopy(e, firstMatch.id, null)) openPrompt(firstMatch.id, null);
                    }
                    if (e.key === 'ArrowDown' && viewMode === 'list' && active) {
                      e.preventDefault();
                      document.querySelector<HTMLButtonElement>('.prompt-row button')?.focus();
                    }
                  }} />
                {!searchQuery && <kbd className="hidden md:inline text-xs">{modifier} K</kbd>}
                {searchQuery && viewMode === 'list' && active &&
                  <kbd aria-hidden="true" className="hidden md:inline text-xs whitespace-nowrap">{modifier} ↵ Copy</kbd>}
              </label>
              <div className="flex items-center gap-1 my-2">
                <h2 className="flex-1 font-semibold truncate pl-2">{getHeaderTitle()}
                  <span className="text-zinc-400 font-normal ml-2 text-sm">{filteredPrompts.length}</span>
                </h2>
                <select title="Sort prompts" aria-label="Sort prompts" value={sortOption}
                  onChange={e => setSortOption(e.target.value as SortOption)}
                  className="text-sm text-zinc-300 bg-black h-10 cursor-pointer">
                  <option value="newest">Newest</option><option value="oldest">Oldest</option>
                  <option value="az">A–Z</option><option value="za">Z–A</option>
                </select>
                <button className="tool" title="Show Favorites" aria-pressed={showFavoritesOnly}
                  onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}><Star /></button>
                <button className="tool" title={viewMode === 'list' ? 'Grid view' : 'List view'}
                  onClick={() => { setReading(false); setViewMode(viewMode === 'list' ? 'grid' : 'list'); }}>
                  {viewMode === 'list' ? <LayoutGrid /> : <ListIcon />}
                </button>
              </div>
              {selectedTag && <button title="Clear tag filter" className="tool text-accent max-w-full"
                onClick={() => setSelectedTag(null)}><XCircle /><span className="truncate">#{selectedTag}</span></button>}
              <div className="results">
                {groupedSearchResults.categories.map(c => <button key={c.id} className="suggestion"
                  onClick={() => handleSearchCategorySelect(c.id)}>Category · {c.name}</button>)}
                {groupedSearchResults.tags.map(tag => <button key={tag} className="suggestion"
                  onClick={() => handleSearchTagSelect(tag)}>Tag · {tag}</button>)}
                {!filteredPrompts.length ? (
                  <div className="px-3 py-8 text-zinc-400">
                    <p>No prompts found</p>
                    <button className="mt-2 text-accent" onClick={() => {
                      handleCategorySelect(null);
                      setShowFavoritesOnly(false);
                    }}>Clear search and filters</button>
                  </div>
                ) : viewMode === 'list' ? filteredPrompts.map(prompt => (
                  <div key={prompt.id} className="prompt-row" aria-current={active?.id === prompt.id}>
                    <button onClick={e => openPrompt(prompt.id, e.currentTarget)} aria-label={prompt.title}
                      aria-keyshortcuts={copyKeys}
                      aria-description="Control or Command plus Enter copies this prompt."
                      onKeyDown={e => {
                        if (quickCopy(e, prompt.id, e.currentTarget)) return;
                        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                        e.preventDefault();
                        const row = e.currentTarget.parentElement;
                        const next = e.key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling;
                        if (next?.classList.contains('prompt-row')) next.querySelector('button')?.focus();
                        else if (e.key === 'ArrowUp') search.current?.focus();
                      }}>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold truncate">{prompt.title}</span>
                        <span className="block truncate text-zinc-400 text-[13px] mt-1">{prompt.content}</span>
                      </span>
                      {prompt.isFavorite && <Star size={14} className="fill-accent text-accent shrink-0" />}
                    </button>
                    <label className="row-select">
                      {prompt.isTemplate ? <Braces size={18} /> : <FileText size={17} />}
                      <input type="checkbox" aria-label={`Select ${prompt.title}`} checked={selectedPromptIds.has(prompt.id)}
                        onChange={() => togglePromptSelection(prompt.id)} />
                    </label>
                  </div>
                )) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
                    {filteredPrompts.map((prompt) => (
                      <div key={prompt.id}>
                        <PromptCard
                          prompt={prompt}
                          category={categories.find((c) => c.id === prompt.categoryId)}
                          onEdit={handleEditPrompt}
                          onDelete={handleDeletePrompt}
                          onToggleFavorite={handleToggleFavorite}
                          onTagClick={handleTagClick}
                          selectedTag={selectedTag}
                          viewMode={viewMode}
                          isSelected={selectedPromptIds.has(prompt.id)}
                          onSelect={togglePromptSelection}
                          onTemplateRequest={handleTemplateRequest}
                          onExpand={handleExpandPrompt}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
            {viewMode === 'list' && active && <PromptPane copyButton={copyButton} key={active.id} prompt={active} categories={categories}
              onDuplicate={prompt => handleEditPrompt(prompt, 'duplicate')}
              onBack={closeReader} onEdit={handleEditPrompt} onExpand={handleExpandPrompt}
              onFavorite={handleToggleFavorite} onDelete={handleDeletePrompt}
              onTag={tag => { handleTagClick(tag); setReading(false); }} />}
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-center gap-2 mb-6">
              <button className="tool md:hidden" ref={menuButton} aria-expanded={mobileSidebarOpen} title="Open menu" onClick={() => setMobileSidebarOpen(true)}><Menu /></button>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-xl font-semibold">{getHeaderTitle()}</h1>
                <p className="text-sm text-zinc-400">{getHeaderSubtitle()}</p>
              </div>
              <button className="tool primary" onClick={() => handleOpenCreateWorkflow()}><Plus /> New</button>
            </header>
            {selectedWorkflow ? (
              <WorkflowDetail
                workflow={selectedWorkflow}
                steps={selectedWorkflowSteps}
                onBack={handleBackToWorkflowList}
                onEdit={() => handleOpenEditWorkflow(selectedWorkflow)}
                onDelete={() => handleDeleteWorkflow(selectedWorkflow.id)}
                onRun={() => handleRunWorkflow(selectedWorkflow)}
                onExport={() => handleExportWorkflow(selectedWorkflow)}
                onAddPrompt={() => handleOpenAddPromptsModal(selectedWorkflow.id)}
                onRemoveStep={handleRemoveWorkflowStep}
                onMoveStep={handleMoveWorkflowStep}
              />
            ) : (
              <WorkflowList
                workflows={sortedWorkflows}
                workflowSteps={workflowSteps}
                onOpen={handleOpenWorkflow}
                onCreate={() => handleOpenCreateWorkflow()}
                onEdit={handleOpenEditWorkflow}
                onDelete={handleDeleteWorkflow}
                onRun={handleRunWorkflow}
                onExportWorkflow={handleExportWorkflow}
                onExportAll={handleExportAllWorkflows}
                onImport={() => workflowFileInputRef.current?.click()}
              />
            )}
          </>
        )}
      </main>

      {/* Hidden workflow CSV file input */}
      <input
        ref={workflowFileInputRef}
        type="file"
        accept=".csv"
        onChange={handleImportWorkflowCSV}
        className="hidden"
      />

      <CombinedPromptModal
        category={categories.find(category => category.id === promptModalPrompt?.categoryId)}
        isOpen={promptModalOpen}
        suspended={showTemplateVariableModal}
        onClose={() => {
          setPromptModalOpen(false);
          setPromptModalPrompt(null);
          setPromptModalMode('view');
          requestAnimationFrame(() => {
            const trigger = editorTrigger.current;
            if (trigger?.isConnected && trigger.getClientRects().length &&
                getComputedStyle(trigger).visibility === 'visible') trigger.focus();
            else (menuButton.current?.offsetWidth ? menuButton.current : search.current)?.focus();
          });
        }}
        onSave={handleSavePrompt}
        prompt={promptModalPrompt}
        categories={categories}
        mode={promptModalMode}
        onTemplateRequest={handleTemplateRequest}
      />

      <ImportResultModal
        isOpen={showImportResult}
        onClose={() => setShowImportResult(false)}
        result={importResult}
        promptsImported={importedPromptsCount}
      />

      <WorkflowImportResultModal
        isOpen={showWorkflowImportResult}
        result={workflowImportResult}
        onClose={() => {
          setShowWorkflowImportResult(false);
          setWorkflowImportResult(null);
        }}
      />

      <TemplateVariableModal
        isOpen={showTemplateVariableModal}
        content={templateToFill?.content || ''}
        onClose={() => {
          setShowTemplateVariableModal(false);
          setTemplateFill(null);
        }}
      />

      <BulkTagsModal
        isOpen={showBulkTagsModal}
        allExistingTags={Object.keys(tagCounts).sort()}
        selectedPromptTags={getSelectedPromptTags()}
        totalSelected={selectedPromptIds.size}
        onClose={() => setShowBulkTagsModal(false)}
        onApply={handleBulkAddTags}
      />

      <BulkMoveModal
        isOpen={showBulkMoveModal}
        categories={categories}
        totalSelected={selectedPromptIds.size}
        onClose={() => setShowBulkMoveModal(false)}
        onApply={handleBulkMove}
      />

      <BulkActionsBar
        disabled={modalOpen || mobileSidebarOpen}
        onWorkflow={() => handleOpenCreateWorkflow(Array.from(selectedPromptIds))}
        selectedCount={selectedPromptIds.size}
        getSelectionText={getSelectionText}
        onDelete={handleBulkDelete}
        onMove={() => setShowBulkMoveModal(true)}
        onTags={() => setShowBulkTagsModal(true)}
        onExport={handleBulkExport}
        onClearSelection={clearSelection}
      />

      <WorkflowEditorModal
        isOpen={showWorkflowEditor}
        workflow={workflowToEdit}
        onClose={() => {
          setShowWorkflowEditor(false);
          setWorkflowToEdit(null);
          setPendingSelectedPromptIds([]);
        }}
        onSave={handleSaveWorkflow}
      />

      <AddPromptToWorkflowModal
        isOpen={showAddPromptToWorkflowModal}
        prompts={prompts}
        existingPromptIds={
          workflowIdForPromptAdd
            ? workflowSteps
                .filter((step) => step.workflowId === workflowIdForPromptAdd)
                .map((step) => step.promptId)
            : []
        }
        onClose={() => {
          setShowAddPromptToWorkflowModal(false);
          setWorkflowIdForPromptAdd(null);
        }}
        onAdd={handleAddPromptsToWorkflow}
      />

      <WorkflowRunnerModal
        isOpen={Boolean(runningWorkflow)}
        workflow={runningWorkflow}
        steps={
          runningWorkflow
            ? workflowSteps
                .filter((step) => step.workflowId === runningWorkflow.id)
                .sort((a, b) => a.order - b.order)
                .map((step) => {
                  const prompt = promptMap.get(step.promptId);
                  return prompt ? { step, prompt } : null;
                })
                .filter((item): item is WorkflowStepWithPrompt => item !== null)
            : []
        }
        onClose={() => setRunningWorkflow(null)}
      />
    </div>
  );
};

export default App;
