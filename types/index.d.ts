// The CC Prompt panel's state: what `prompt.js list --json` prints, and the
// small bits of the panel's own form.

export type PromptItem = {
  name: string;
  title: string;
  mode: 'box' | 'send';
  tags: string[];
  level: 'project' | 'global';
  file: string;
  preview: string;
  shadowed: boolean;
};

export type PromptView = {
  home: string;
  project: { kind: 'group' | 'folder'; name: string };
  project_dir: string;
  global_dir: string;
  prompts: PromptItem[];
  notices: string[];
  watch: string[];
  placeholders: string[];
};

declare module 'claude-code' {
  interface PluginState {
    'cc-prompt': {
      view: PromptView | null;
      problem: string | null;
      // What the Find box holds.
      filter: string;
      // The title typed for "Save Box As Prompt".
      title: string;
      // Where the next saved prompt goes.
      level: 'project' | 'global';
      // The prompt whose Remove was pressed once, waiting for the second press.
      confirm: string | null;
    };
  }
}
