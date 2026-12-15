# clawkey: convenience targets.
.PHONY: help link ui ui-demo

help:
	@echo "make link     symlink clawkey onto your PATH (npm link)"
	@echo "make ui       open the dashboard on your real vault folder"
	@echo "make ui-demo  open the dashboard on fixture data (safe to show people)"

link:
	npm link

ui:
	node bin/clawkey.mjs serve --open

ui-demo:
	node bin/clawkey.mjs serve --demo --open
