// Replaces a node's children, skipping null, undefined and false, the same way el() does.
import { append } from '../util.js';

export function put(node, ...children) {
  node.replaceChildren();
  append(node, children);
  return node;
}
