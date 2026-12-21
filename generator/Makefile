PYTHON ?= python3
INPUT ?= fixtures/miguel.json
PY=.venv/bin/python
.PHONY: setup doctor test demo generate worker
setup:
	$(PYTHON) -m venv .venv
	$(PY) -m pip install --disable-pip-version-check --no-cache-dir -e '.[test]'
doctor:
	$(PY) -m src.cli doctor
test:
	$(PY) -m pytest -q
demo:
	$(PY) -m src.cli demo
generate:
	$(PY) -m src.cli generate --input "$(INPUT)"
worker:
	$(PY) -m src.cli worker

.PHONY: varg-quote
varg-quote:
	$(PY) -m src.varg
