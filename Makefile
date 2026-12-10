# clawkey — convenience targets.
.PHONY: help link ui ui-demo demo gif shot clean

help:
	@echo "make link     symlink clawkey onto your PATH (npm link)"
	@echo "make ui       open the dashboard on your real vault folder"
	@echo "make ui-demo  open the dashboard on fixture data (safe to show people)"
	@echo "make demo     re-record demo/session.txt against your vault and rebuild the GIF"
	@echo "make gif      rebuild the GIF from the existing recording"
	@echo "make clean    delete the rendered frame cache"

link:
	npm link

ui:
	node bin/clawkey.mjs serve --open

ui-demo:
	node bin/clawkey.mjs serve --demo --open

# Records a REAL session against whatever vault this machine is paired with.
demo:
	python3 demo/record.py demo/session.txt demo/session.json
	node demo/make-gif.mjs demo/session.json demo/clawkey-demo.gif

gif:
	node demo/make-gif.mjs demo/session.json demo/clawkey-demo.gif

clean:
	node -e "const{rmSync}=require('node:fs'),{join}=require('node:path');const d=join(process.env.TMPDIR||'/tmp','clawkey-frames');rmSync(d,{recursive:true,force:true});console.log('removed '+d)"
