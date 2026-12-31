export interface EvalElement {
  tagName?: string;
  id?: string;
  type?: string;
  value?: unknown;
  textContent?: string | null;
  labels?: ArrayLike<{ textContent?: string | null }>;
  shadowRoot?: EvalRoot | null;
  children?: ArrayLike<unknown>;
  parentElement?: EvalElement | null;
  previousElementSibling?: EvalElement | null;
  nextElementSibling?: EvalElement | null;
  getAttribute?: (name: string) => string | null;
  hasAttribute?: (name: string) => boolean;
  getRootNode?: () => unknown;
  querySelectorAll?: (selector: string) => ArrayLike<unknown>;
  querySelector?: (selector: string) => unknown;
  matches?: (selector: string) => boolean;
  getElementById?: (id: string) => unknown;
  disabled?: boolean;
  checked?: boolean;
  required?: boolean;
  selected?: boolean;
  multiple?: boolean;
  href?: string | null;
}

export interface EvalRoot {
  querySelectorAll?: (selector: string) => ArrayLike<unknown>;
  getElementById?: (id: string) => unknown;
  querySelector?: (selector: string) => unknown;
  children?: ArrayLike<unknown>;
  body?: unknown;
  documentElement?: unknown;
}

export interface RawSensitivePageEntry {
  identifiers: string[];
  value: string;
}
