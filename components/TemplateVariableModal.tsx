import { CopyButton } from './CopyButton';
import { useEffect, useState } from 'react';
import { X, AlertCircle } from 'lucide-react';
import { wrapDialogTab } from '../utils/dialogFocus';
import { extractVariables, renderTemplate } from '../utils/templateVariables';

interface TemplateVariableModalProps {
  isOpen: boolean;
  content: string;
  onClose: () => void;
}

export function TemplateVariableModal({
  isOpen,
  content,
  onClose,
}: TemplateVariableModalProps) {
  const [variables, setVariables] = useState<Record<string, string>>({});

  useEffect(() => { setVariables({}); }, [isOpen, content]);

  if (!isOpen) return null;

  const varNames = extractVariables(content);

  const handleUpdate = (varName: string, value: string) => {
    setVariables((prev) => ({
      ...prev,
      [varName]: value,
    }));
  };

  const allFilled = varNames.every((v) => Object.prototype.hasOwnProperty.call(variables, v) && variables[v].trim());

  return (
    <div role="dialog" aria-modal="true" tabIndex={-1} aria-labelledby="template-heading"
      onKeyDown={event => {
        wrapDialogTab(event);
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onClose();
        }
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="bg-black-100 border border-black-300 w-full max-w-2xl rounded-2xl shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-black-300">
          <h2 id="template-heading" className="text-xl font-bold text-white">Fill Template Variables</h2>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-white transition-colors"
            autoFocus={!varNames.length}
            title="Close"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {varNames.length === 0 ? (
            <div className="flex items-start gap-3 p-4 bg-yellow-950/30 border border-yellow-800/30 rounded-lg text-yellow-400 text-sm">
              <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <p>This template has no variables. Copy it as-is.</p>
            </div>
          ) : (
            <div className="space-y-6">
              <p className="text-sm text-zinc-300">
                Enter values for the {varNames.length} variable
                {varNames.length !== 1 ? 's' : ''} in this template:
              </p>

              {varNames.map((varName, index) => (
                <div key={varName} className="space-y-2">
                  <label htmlFor={`template-variable-${index}`} className="block text-sm font-medium text-zinc-300">
                    {varName}
                  </label>
                  <textarea
                    aria-label={varName}
                    id={`template-variable-${index}`} autoFocus={index === 0}
                    placeholder={`Enter ${varName}...`}
                    value={Object.prototype.hasOwnProperty.call(variables, varName) ? variables[varName] : ''}
                    onChange={(e) => handleUpdate(varName, e.target.value)}
                    rows={4}
                    className="w-full bg-black-200 border border-black-300 rounded-lg px-4 py-2.5 text-white focus:ring-2 focus:ring-accent focus:border-transparent outline-none transition-all resize-y"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-black-300 flex flex-wrap justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-black-200 transition-colors font-medium"
          >
            Cancel
          </button>
          <CopyButton text={content} scope={variables} label="Copy as-is" confirmation="Template copied"
            className="tool border border-black-300" onCopied={onClose} />
          {varNames.length > 0 && (
            <CopyButton text={renderTemplate(content, variables)} scope={variables} label="Copy with Variables"
              className="tool primary disabled:opacity-50" disabled={!allFilled} onCopied={onClose} />
          )}
        </div>
      </div>
    </div>
  );
}
