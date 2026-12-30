# Run from the directory containing workspace.blood. See BUILD.md for setup.
# Keep a single compiler invocation active per checkout, even with make -j.
.NOTPARALLEL:
.DELETE_ON_ERROR:
.DEFAULT_GOAL := all

PYTHON ?= python3
NODE ?= node
DESKTOP_ARGS ?=

ifeq ($(OS),Windows_NT)
  LIB := build/station.dll
else ifeq ($(shell uname -s),Darwin)
  LIB := build/station.dylib
else
  LIB := build/station.so
endif

BLOOD_SOURCES := workspace.blood $(wildcard app/*.blood lib/*/*.blood)
V59 := reference/v59
ASSET_INPUTS := $(wildcard $(V59)/*.mjs $(V59)/reference-pack/part-*.json \
                    $(V59)/data/icd10/codes-*.json) $(V59)/protocols.json $(V59)/facilities.json

.PHONY: all native wasm web assets run demo snapshot check lint test test-native \
        test-vm test-qt test-worksheets test-flow test-parity clean

all: native web
native: $(LIB) assets
wasm: build/station.wasm assets
assets: build/assets.json

build:
	mkdir -p build

$(LIB): $(BLOOD_SOURCES) Makefile | build
	blood build station --emit cdylib --emit-header build/station.h -o $@

build/station.wasm: $(BLOOD_SOURCES) Makefile | build
	blood build station --target wasm32-unknown-unknown --emit cdylib -o $@

build/assets.json: scripts/assets.mjs $(ASSET_INPUTS) | build
	$(NODE) scripts/assets.mjs

web: wasm
	$(NODE) scripts/bundle.mjs

run: native
	$(PYTHON) hosts/desktop.py $(DESKTOP_ARGS)

demo: native
	$(PYTHON) hosts/desktop.py --demo $(DESKTOP_ARGS)

snapshot: native
	QT_QPA_PLATFORM=offscreen $(PYTHON) hosts/desktop.py --snapshot build/overview.png $(DESKTOP_ARGS)

check:
	blood check

lint:
	blood lint

test: check test-native test-vm test-parity test-qt test-worksheets test-flow

test-native:
	BLOOD_NO_VERDICT_CACHE=1 blood test --engine native

test-vm:
	BLOOD_NO_VERDICT_CACHE=1 blood test --engine vm

test-parity:
	$(NODE) scripts/encounter-fields.mjs --check
	$(NODE) lib/chart/generate-v59.mjs --check
	$(NODE) lib/calc/generate-catalog.mjs --check
	$(NODE) lib/calc/compare.mjs --wasm
	$(NODE) lib/reason/parity.mjs

test-qt: native
	QT_QPA_PLATFORM=offscreen $(PYTHON) -B tests/desktop_test.py

test-worksheets: wasm
	$(NODE) tests/worksheets.mjs

test-flow: wasm
	$(NODE) tests/flow.mjs
	$(NODE) tests/medication.mjs
	$(NODE) tests/recovery.mjs
	$(NODE) tests/rapid.mjs
	$(NODE) tests/guide.mjs
	$(NODE) tests/legacy.mjs
	$(NODE) tests/lifecycle.mjs
	$(NODE) tests/assessment.mjs

clean:
	$(RM) build/station.so build/station.dll build/station.dylib build/station.h \
	      build/station.wasm build/assets.json build/Clinical_Workstation_Blood.html build/Blood.html build/overview.png
	$(RM) build/pages/index.html build/pages/sw.js build/pages/manifest.webmanifest build/pages/icon.svg build/pages/.nojekyll build/pages/blood-*.png build/pages/apple-touch-icon.png build/pages/pdf-lib.js
