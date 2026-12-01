/** @fileoverview Shared ECMAScript parser and syntax traversal for quality gates. */
import {parse} from 'acorn';

/**
 * Parses an ES module without invoking a type checker or modifying its text.
 * @param {string} filename File used in syntax error messages.
 * @param {string} source Original JavaScript text.
 * @return {{program: *, comments: !Array<*>, tokens: !Array<*>, semicolons: !Array<number>}} Parsed tree, comments and tokens with source offsets.
 */
export function parseJavaScript(filename, source) {
  const comments = [];
  const tokens = [];
  const semicolons = [];
  try {
    const program = parse(source, {ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true, onComment: comments, onToken: tokens,
      /**
       * Records an automatic semicolon at the preceding token boundary.
       * @param {number} position Offset reported by Acorn.
       */
      onInsertedSemicolon: position => {semicolons.push(position);}});
    return {program, comments, tokens, semicolons};
  } catch (error) {
    throw new Error(`${filename}: ${error.message}`, {cause: error});
  }
}

/**
 * Visits each direct ESTree child, ignoring location data and scalar properties.
 * @param {*} node Parent syntax node.
 * @param {(node: *) => void} visit Callback for each child.
 */
export function forEachChild(node, visit) {
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child.type === 'string') visit(child);
    }
  }
}

/**
 * Scope bindings used for resolving literal computed property keys.
 * @typedef {{parent: ListenerScope|null, bindings: Map<string, string|null>, variableScope: boolean}} ListenerScope
 */

/**
 * Reads a literal string, including a template literal without substitutions.
 * @param {*} node ESTree expression.
 * @return {string|null} Known string or null for other expressions.
 */
function literalString(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

/**
 * Registers binding names, including destructured names that shadow constants.
 * @param {ListenerScope} scope Lexical declaration scope.
 * @param {*} pattern ESTree binding pattern.
 * @param {string|null=} value Known value for a simple constant binding.
 */
function registerBinding(scope, pattern, value = null) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') scope.bindings.set(pattern.name, value);
  else if (pattern.type === 'AssignmentPattern') registerBinding(scope, pattern.left);
  else if (pattern.type === 'RestElement') registerBinding(scope, pattern.argument);
  else if (pattern.type === 'ArrayPattern') for (const element of pattern.elements) registerBinding(scope, element);
  else if (pattern.type === 'ObjectPattern') for (const property of pattern.properties) registerBinding(scope, property.type === 'RestElement' ? property.argument : property.value);
}

/**
 * Finds the scope for a var declaration, rather than its enclosing block.
 * @param {ListenerScope} scope Current lexical scope.
 * @return {ListenerScope} Function, static block or module scope.
 */
function variableScope(scope) {
  while (!scope.variableScope && scope.parent) scope = scope.parent;
  return scope;
}

/**
 * Resolves a literal or a directly initialized, lexically visible const key.
 * @param {*} key ESTree property expression.
 * @param {ListenerScope} scope Current lexical scope.
 * @return {string|null} Known computed property name.
 */
function computedKey(key, scope) {
  if (key.type === 'Identifier') {
    for (let current = scope; current; current = current.parent) {
      if (current.bindings.has(key.name)) return current.bindings.get(key.name);
    }
  }
  return literalString(key);
}

/**
 * Counts static addEventListener references, including optional chaining,
 * computed literal keys, local const string keys and aliases obtained through
 * member access/destructuring. No evaluation of compound expressions, mutable
 * keys, imported constants or arbitrary data flow is attempted.
 * @param {string} filename Diagnostic source name.
 * @param {string} source JavaScript module source.
 * @return {number} Number of static registration references.
 */
export function countListenerReferences(filename, source) {
  const {program} = parseJavaScript(filename, source);
  /** @type {WeakMap<object, ListenerScope>} */
  const scopes = new WeakMap();
  /** @type {ListenerScope} */
  const root = {parent: null, bindings: new Map(), variableScope: true};
  /**
   * Collects declarations before inspecting references, including shadowing by
   * parameters, mutable bindings and block-local declarations.
   * @param {*} node Current ESTree node.
   * @param {ListenerScope} parent Enclosing scope.
   */
  function collect(node, parent) {
    const fn = isFunction(node);
    const cls = ['ClassDeclaration', 'ClassExpression'].includes(node.type);
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') registerBinding(parent, node.id);
    const ownVariableScope = fn || node.type === 'StaticBlock';
    const ownScope = ownVariableScope || cls || ['BlockStatement', 'CatchClause', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'SwitchStatement'].includes(node.type);
    const scope = ownScope ? {parent, bindings: new Map(), variableScope: ownVariableScope} : parent;
    scopes.set(node, scope);
    if (fn || cls) registerBinding(scope, node.id);
    if (fn) for (const param of node.params) registerBinding(scope, param);
    if (node.type === 'CatchClause') registerBinding(scope, node.param);
    if (node.type === 'ImportDeclaration') for (const specifier of node.specifiers) registerBinding(scope, specifier.local);
    if (node.type === 'VariableDeclaration') {
      const target = node.kind === 'var' ? variableScope(scope) : scope;
      for (const declaration of node.declarations) registerBinding(target, declaration.id, node.kind === 'const' ? literalString(declaration.init) : null);
    }
    forEachChild(node, child => collect(child, node.type === 'SwitchStatement' && child === node.discriminant ? parent : scope));
  }
  collect(program, root);
  let count = 0;
  /**
   * Visits each syntax node, including optional-chain member expressions.
   * @param {*} node Current ESTree node.
   */
  function visit(node) {
    const scope = scopes.get(node);
    if (node.type === 'MemberExpression') {
      const name = node.computed ? computedKey(node.property, scope) : node.property.name;
      if (name === 'addEventListener') count++;
    }
    if (node.type === 'ObjectPattern') {
      for (const property of node.properties) {
        if (property.type === 'Property' && (property.computed ? computedKey(property.key, scope) : property.key.name ?? property.key.value) === 'addEventListener') count++;
      }
    }
    forEachChild(node, visit);
  }
  visit(program);
  return count;
}

/**
 * Checks whether a node introduces its own function scope.
 * @param {*} node Syntax node or absent child.
 * @return {boolean} True for declarations, expressions and arrows.
 */
export function isFunction(node) {
  return ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node?.type);
}

/**
 * Removes the export wrapper around a declaration, when present.
 * @param {*} node Module statement.
 * @return {*} Inner declaration or original statement.
 */
export function declarationOf(node) {
  return ['ExportNamedDeclaration', 'ExportDefaultDeclaration'].includes(node.type) ? node.declaration : node;
}

/**
 * Finds a return value without traversing into nested function scopes.
 * @param {*} fn Function whose return contract is checked.
 * @param {((node: *) => boolean)=} matches Predicate for the returned expression.
 * @return {boolean} Whether the function returns a matching expression.
 */
export function returnsValue(fn, matches = () => true) {
  if (fn.type === 'ArrowFunctionExpression' && fn.expression) return matches(fn.body);
  let result = false;
  /**
   * Visits the current function body, excluding nested scopes.
   * @param {*} node Current syntax node.
   */
  function visit(node) {
    if (node !== fn && isFunction(node)) return;
    if (node.type === 'ReturnStatement' && node.argument && matches(node.argument)) result = true;
    if (!result) forEachChild(node, visit);
  }
  visit(fn);
  return result;
}

/**
 * Extracts a parameter's binding, unwrapping default and rest parameters.
 * @param {*} param ESTree parameter pattern.
 * @return {*} Identifier or destructuring pattern.
 */
export function parameterBinding(param) {
  return param.type === 'AssignmentPattern' ? param.left : param.type === 'RestElement' ? param.argument : param;
}
