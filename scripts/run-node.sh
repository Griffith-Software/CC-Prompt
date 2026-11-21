#!/bin/sh
# Starts a CC Prompt script with Node.js, for the hooks.
#
#   sh run-node.sh script.js
#
# Uses the plugin's "Node.js path" option when it is set (Claude Code exports
# it as CLAUDE_PLUGIN_OPTION_NODE_PATH), otherwise the node on PATH. If neither
# works, it tells the user how to fix it instead of failing the session.

say() {
  # Hook output with a message for the user. Messages are fixed text, so
  # nothing needs escaping.
  printf '{"systemMessage":"CC Prompt: %s"}\n' "$1"
  exit 0
}

node_bin=${CLAUDE_PLUGIN_OPTION_NODE_PATH:-}
if [ -n "$node_bin" ]; then
  # A folder is fine too: look for node inside it.
  if [ -d "$node_bin" ]; then
    for name in node.exe node; do
      if [ -f "$node_bin/$name" ]; then
        node_bin="$node_bin/$name"
        break
      fi
    done
  fi
  [ -f "$node_bin" ] || say "the plugin's Node.js path doesn't point to node, so the prompt list wasn't loaded. Fix it with: claude plugin configure cc-prompt@cc-prompt"
else
  node_bin=$(command -v node 2>/dev/null) || node_bin=
  [ -n "$node_bin" ] || say "Node.js wasn't found, so the prompt list wasn't loaded. Set the plugin's Node.js path (claude plugin configure cc-prompt@cc-prompt) or put node on PATH."
fi

exec "$node_bin" "$@"
