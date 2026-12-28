import React, { useState } from 'react';
import { Category } from '../types';
import { LayoutGrid, Plus, Download, Upload, Workflow, Trash2, Edit2, Tag, HelpCircle, ChevronLeft, ChevronRight, X } from 'lucide-react';

import { Brand, CategoryDot } from './PromptPane';

interface SidebarProps {
  disabled: boolean;
  onNew: () => void;
  workflows: boolean;
  onWorkflows: () => void;
  onImport: () => void;
  onExport: () => void;
  categories: Category[];
  selectedCategoryId: string | null;
  onSelectCategory: (id: string | null) => void;
  onAddCategory: (name: string) => Promise<boolean>;
  onDeleteCategory: (id: string) => void;
  onEditCategory: (id: string, name: string) => Promise<boolean>;
  tagCounts: Record<string, number>;
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onMobileClose: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({
  disabled, categories, onNew, workflows, onWorkflows, onImport, onExport,
  selectedCategoryId,
  onSelectCategory,
  onAddCategory,
  onDeleteCategory,
  onEditCategory,
  tagCounts,
  selectedTag,
  onSelectTag,
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onMobileClose,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newCategoryName.trim()) {
      if (!await onAddCategory(newCategoryName.trim())) return;
      setNewCategoryName('');
      setIsAdding(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (editName.trim()) {
      if (!await onEditCategory(id, editName.trim())) return;
      setEditingId(null);
    }
  };

  const startEdit = (e: React.MouseEvent, category: Category) => {
    e.stopPropagation();
    setEditingId(category.id);
    setEditName(category.name);
  };

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (window.confirm('Are you sure you want to delete this category? Prompts within it will be moved to Uncategorized.')) {
      onDeleteCategory(id);
    }
  };

  const handleSelectCategory = (id: string | null) => {
    onSelectCategory(id);
    onMobileClose();
  };

  const handleSelectTag = (tag: string | null) => {
    onSelectTag(tag);
    onMobileClose();
  };

  React.useEffect(() => {
    if (isMobileOpen) document.querySelector<HTMLButtonElement>('.vault-nav [title="Close menu"]')?.focus();
  }, [isMobileOpen]);

  const sortedTags = Object.keys(tagCounts).sort();

  // Build aside class string without inline comments (Tailwind purge-safe)
  const desktopWidth = isCollapsed ? 'md:w-16' : 'md:w-64';
  const mobileTranslate = isMobileOpen ? 'translate-x-0' : '-translate-x-full invisible md:visible';

  return (
    <>
      {/* Mobile backdrop overlay */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 md:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}

      <aside inert={disabled}
        className={`vault-nav h-dvh bg-black-100 border-r border-black-300 flex flex-col fixed left-0 top-0 overflow-hidden z-40 transition-all duration-300 w-72 md:translate-x-0 ${mobileTranslate} ${desktopWidth}`}
      >
        {/* Header */}
        <div className="flex items-center border-b border-black-300 flex-shrink-0 h-[73px] px-4">
          {isCollapsed ? (
            <div className="hidden md:flex w-full justify-center">
              <button
                onClick={onToggleCollapse}
                title="Expand sidebar"
                className="w-full flex justify-center p-1.5 rounded-lg text-zinc-500 hover:text-accent hover:bg-black-200 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : null}

          {!isCollapsed && (
            <>
              <div className="flex-1">
                <Brand />
              </div>
              {/* Desktop: collapse toggle */}
              <button
                onClick={onToggleCollapse}
                title="Collapse sidebar"
                className="hidden md:flex p-1.5 rounded-lg text-zinc-500 hover:text-accent hover:bg-black-200 transition-colors flex-shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              {/* Mobile: close (X) button */}
              <button
                onClick={onMobileClose}
                title="Close menu"
                className="md:hidden p-1.5 rounded-lg text-zinc-500 hover:text-accent hover:bg-black-200 transition-colors flex-shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        {/* Scrollable body */}
        <div className={`flex-1 overflow-y-auto ${isCollapsed ? 'md:p-2 p-4' : 'p-4'} space-y-6`}>

          <button title="New prompt" className="tool primary w-full" onClick={() => { onMobileClose(); onNew(); }}>
            <Plus />{!isCollapsed && 'New prompt'}
          </button>
          {/* Library */}
          <div>
            {!isCollapsed && (
              <p className="text-xs font-semibold text-zinc-500 tracking-normal mb-2 px-2">Library</p>
            )}
            <div className="space-y-1">
              <button
                onClick={() => handleSelectCategory(null)}
                title="All Prompts"
                className={`w-full flex items-center rounded-lg text-sm transition-all duration-200 ${
                  isCollapsed ? 'md:justify-center md:p-2 gap-3 px-3 py-2' : 'gap-3 px-3 py-2'
                } ${
                  !workflows && selectedCategoryId === null
                    ? 'bg-accent-light text-accent font-medium'
                    : 'text-zinc-400 hover:bg-black-200 hover:text-zinc-200'
                }`}
              >
                <LayoutGrid className="w-4 h-4 flex-shrink-0" />
                {!isCollapsed && 'All Prompts'}
              </button>

              <button
                onClick={() => handleSelectCategory('uncategorized')}
                title="Uncategorized"
                className={`w-full flex items-center rounded-lg text-sm transition-all duration-200 ${
                  isCollapsed ? 'md:justify-center md:p-2 gap-3 px-3 py-2' : 'gap-3 px-3 py-2'
                } ${
                  !workflows && selectedCategoryId === 'uncategorized'
                    ? 'bg-accent-light text-accent font-medium'
                    : 'text-zinc-400 hover:bg-black-200 hover:text-zinc-200'
                }`}
              >
                <HelpCircle className="w-4 h-4 flex-shrink-0" />
                {!isCollapsed && 'Uncategorized'}
              </button>
            </div>
          </div>

          {/* Categories */}
          {!isCollapsed && (
            <div>
              <div className="flex items-center justify-between mb-2 px-2">
                <p className="text-xs font-semibold text-zinc-500 tracking-normal">Categories</p>
                <button
                  onClick={() => setIsAdding(true)}
                  className="text-zinc-500 hover:text-accent transition-colors"
                  title="Add Category"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {isAdding && (
                <form onSubmit={handleAddSubmit} className="mb-2 px-2 flex gap-2">
                  <input
                    autoFocus
                    type="text"
                    aria-label="New category name"
                    onKeyDown={e => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setIsAdding(false);
                      }
                    }}
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Name..."
                    className="flex-1 min-w-0 bg-black-200 text-white text-sm px-3 py-2 rounded border border-accent/50 focus:outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 bg-accent hover:bg-accent-hover text-black text-sm font-medium rounded transition-colors flex-shrink-0"
                  >
                    Add
                  </button>
                </form>
              )}

              <div className="space-y-1">
                {categories.map((category, index) => (
                  <div key={category.id} className="relative group">
                    {editingId === category.id ? (
                      <form onSubmit={(e) => handleEditSubmit(e, category.id)} className="px-2 flex gap-2 w-full">
                        <input
                          autoFocus
                          type="text"
                          aria-label="Category name"
                          onKeyDown={e => {
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              setEditingId(null);
                            }
                          }}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Enter category name"
                          className="flex-1 min-w-0 bg-black-200 text-white text-sm px-3 py-2 rounded border border-accent/50 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="px-3 py-2 bg-accent hover:bg-accent-hover text-black text-sm font-medium rounded transition-colors flex-shrink-0"
                        >
                          Save
                        </button>
                      </form>
                    ) : (
                      <div
                        className={`w-full flex items-center justify-between pl-3 pr-1 rounded-lg text-sm transition-all duration-200 group ${
                          !workflows && selectedCategoryId === category.id
                            ? 'bg-accent-light text-accent font-medium'
                            : 'text-zinc-400 hover:bg-black-200 hover:text-zinc-200'
                        }`}
                      >
                        <button onClick={() => handleSelectCategory(category.id)} className="flex flex-1 items-center gap-3 min-w-0 py-2.5">
                          <CategoryDot index={index} />
                          <span className="truncate">{category.name}</span>
                        </button>
                        {/* Mobile: always visible. Desktop: hover-reveal */}
                        <div className="flex items-center opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
                          <button aria-label={'Rename ' + category.name} onClick={(e) => startEdit(e, category)} className="p-2 hover:text-blue-400">
                            <Edit2 className="w-3 h-3" />
                          </button>
                          <button aria-label={'Delete ' + category.name} onClick={(e) => handleDelete(e, category.id)} className="p-2 hover:text-red-400">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {categories.length === 0 && !isAdding && (
                <div className="text-center py-4 px-2">
                  <p className="text-zinc-600 text-xs italic">No categories yet.</p>
                </div>
              )}
            </div>
          )}

          {/* Tags */}
          {!isCollapsed && sortedTags.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-zinc-500 tracking-normal mb-2 px-2">Tags</p>
              <div className="space-y-1">
                {sortedTags.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => handleSelectTag(selectedTag === tag ? null : tag)}
                    className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-sm transition-all duration-200 ${
                      selectedTag === tag
                        ? 'bg-accent-light text-accent font-medium'
                        : 'text-zinc-400 hover:bg-black-200 hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <Tag className="w-3 h-3 flex-shrink-0" />
                      <span className="truncate">{tag}</span>
                    </div>
                    <span className="text-xs bg-black-200 text-zinc-500 px-2 py-1 rounded">
                      {tagCounts[tag]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="nav-actions">
          <button className="tool" title="Workflows" aria-pressed={workflows}
            onClick={() => { onMobileClose(); onWorkflows(); }}><Workflow />{!isCollapsed && 'Workflows'}</button>
          <button className="tool" title="Import prompts from CSV"
            onClick={() => { onMobileClose(); onImport(); }}><Upload />{!isCollapsed && 'Import prompts'}</button>
          <button className="tool" title="Export prompts as CSV"
            onClick={() => { onMobileClose(); onExport(); }}><Download />{!isCollapsed && 'Export prompts'}</button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
