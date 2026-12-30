/**
 * DABERHA AI — Pure Chat UI Layout & Message Alignment Rules
 * Guarantees that:
 * 1. Sending messages, streaming, or loading/resetting conversations NEVER swaps
 *    the mounted chat view component or triggers layout switching.
 * 2. User messages ALWAYS align physically to the LEFT, and AI responses ALWAYS
 *    align physically to the RIGHT regardless of UI direction (RTL or LTR).
 */

export type ChatViewMode = 'home-inline' | 'chat-page';

export interface MessageAlignmentSpec {
  rowDir: 'ltr';
  rowJustifyClass: 'justify-start' | 'justify-end';
  physicalSide: 'left' | 'right';
}

/**
 * Resolves the permanent view shell solely from route mode (`isHomeMode`).
 * Intentionally ignores message count, streaming state, and loading state so
 * React never unmounts or swaps the page UI when a message is sent.
 */
export function resolveChatViewMode(isHomeMode: boolean): ChatViewMode {
  return isHomeMode ? 'home-inline' : 'chat-page';
}

/**
 * Returns physical alignment classes immune to RTL/LTR page direction:
 * - user -> LEFT (`dir="ltr"` + `justify-start`)
 * - assistant -> RIGHT (`dir="ltr"` + `justify-end`)
 */
export function getMessageAlignmentSpec(role: 'user' | 'assistant'): MessageAlignmentSpec {
  if (role === 'user') {
    return {
      rowDir: 'ltr',
      rowJustifyClass: 'justify-start',
      physicalSide: 'left',
    };
  }
  return {
    rowDir: 'ltr',
    rowJustifyClass: 'justify-end',
    physicalSide: 'right',
  };
}
