/* Curve Cut — heavy-model density dialog: choose triangle count, wait for
   load-time repair, simplify in the compute worker. */

(() => {
    "use strict";

    const CC = window.CurveCut;
    const LAST_KEY = "curvecut.density.last";
    const HEAVY_KEY = "curvecut.density.heavyAt";
    const DEFAULT_HEAVY = 500_000;
    const DEFAULT_COUNT = 375_000;

    const overlay = document.getElementById("simplify-overlay");
    const modal = document.getElementById("simplify-modal");
    const text = document.getElementById("simplify-text");
    const status = document.getElementById("density-status");
    const slider = document.getElementById("density-slider");
    const countBox = document.getElementById("density-count");
    const readout = document.getElementById("density-readout");
    const heavyAtBox = document.getElementById("density-heavy-at");
    const keepBtn = document.getElementById("simplify-keep");
    const goBtn = document.getElementById("simplify-go");

    let open = false;
    let applying = false;
    let cancelRequested = false;
    let dialogState = "closed"; // checking | ready | refused | applying
    let model = null;
    let original = 0;
    let minCount = 0;
    let maxCount = 0;
    let count = 0;
    let primeSerial = 0;
    const trap = CC.a11y.makeFocusTrap(modal);

    function triCount(piece) {
        const g = piece.geometry;
        return (g.getIndex() ? g.getIndex().count : g.getAttribute("position").count) / 3;
    }

    function makeCancelled() {
        if (CC.compute && CC.compute.ComputeCancelled) return new CC.compute.ComputeCancelled();
        const err = new Error("Cancelled");
        err.name = "ComputeCancelled";
        return err;
    }

    function throwIfCancelled() {
        if (cancelRequested) throw makeCancelled();
    }

    function readHeavyAt() {
        let raw;
        try { raw = window.localStorage.getItem(HEAVY_KEY); } catch (_) { return DEFAULT_HEAVY; }
        if (raw === null || raw === "") return DEFAULT_HEAVY;
        if (!/^\d+$/.test(raw)) return DEFAULT_HEAVY;
        if (raw === "0") return 0;
        return parseInt(raw, 10);
    }

    function readLast() {
        let raw;
        try { raw = window.localStorage.getItem(LAST_KEY); } catch (_) { return null; }
        if (raw === null || raw === "") return null;
        if (!/^\d+$/.test(raw)) return null;
        const parsed = parseInt(raw, 10);
        return parsed > 0 ? parsed : null;
    }

    function writeLast(value) {
        try { window.localStorage.setItem(LAST_KEY, String(value)); } catch (_) { /* ignore */ }
    }

    function writeHeavyAt(value) {
        try { window.localStorage.setItem(HEAVY_KEY, String(value)); } catch (_) { /* ignore */ }
    }

    const math = {
        countAt(pos, min, max) {
            return min * (max / min) ** (pos / 1000);
        },
        posOf(countVal, min, max) {
            return 1000 * Math.log(countVal / min) / Math.log(max / min);
        },
        snap(v) {
            const p = 10 ** (Math.floor(Math.log10(v)) - 1);
            return Math.round(v / p) * p;
        },
        readout(countVal, originalTris) {
            const raw = 100 * countVal / originalTris;
            const rounded = Math.round(raw);
            const pct = (rounded === 0 && raw > 0 && raw < 1) ? "<1%" : `${rounded}%`;
            const mb = (84 + 50 * countVal) / 1e6;
            const mbText = mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
            return `${pct} · ≈ ${mbText} MB`;
        },
    };

    function setDialogState(next) {
        dialogState = next;
    }

    function fillSentence() {
        text.textContent =
            `It has ${original.toLocaleString()} triangles. Choose how many to keep — fewer is ` +
            `faster to cut, more keeps fine detail. Your original file is never modified.`;
    }

    function render() {
        countBox.value = count.toLocaleString();
        if (minCount < maxCount) {
            slider.value = String(math.posOf(count, minCount, maxCount));
        }
        readout.textContent = math.readout(count, original);
    }

    function setControlEnabled(on) {
        const disabled = !on;
        slider.disabled = disabled;
        countBox.disabled = disabled;
        if (on && minCount < maxCount) {
            goBtn.hidden = false;
            goBtn.disabled = false;
        } else if (!on && dialogState !== "refused") {
            goBtn.hidden = false;
            goBtn.disabled = true;
        }
    }

    function initialCount() {
        const last = readLast();
        const seed = last !== null ? last : DEFAULT_COUNT;
        return Math.min(maxCount, Math.max(minCount, seed));
    }

    function parseDigits(raw) {
        const digits = raw.replace(/\D/g, "");
        if (!digits) return null;
        const parsed = parseInt(digits, 10);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function show(piece, openSource) {
        model = piece;
        original = Math.round(triCount(piece));
        maxCount = original;
        minCount = Math.min(10_000, original);
        count = initialCount();

        fillSentence();

        const heavyStored = readHeavyAt();
        heavyAtBox.value = heavyStored === 0 ? "0" : heavyStored.toLocaleString();

        open = true;
        goBtn.textContent = "Apply";
        goBtn.hidden = false;
        render();
        trap.activate();
        gsap.to(overlay, { autoAlpha: 1, duration: CC.a11y.dur(0.4), ease: "power2.out" });
        gsap.fromTo(modal, { autoAlpha: 0, scale: 0.95 },
            { autoAlpha: 1, scale: 1, duration: CC.a11y.dur(0.5), ease: "power4.out" });

        if (openSource === "load") {
            status.textContent = "Checking the mesh…";
            setDialogState("checking");
            setControlEnabled(false);
            keepBtn.focus();
        } else {
            status.textContent = "";
            setDialogState("ready");
            if (minCount === maxCount) {
                setControlEnabled(false);
                goBtn.disabled = true;
            } else {
                setControlEnabled(true);
                if (document.activeElement !== heavyAtBox) countBox.focus();
            }
        }
    }

    function hide() {
        if (!open) return;
        open = false;
        applying = false;
        cancelRequested = false;
        setDialogState("closed");
        model = null;
        trap.deactivate();
        gsap.to(overlay, { autoAlpha: 0, duration: CC.a11y.dur(0.4), ease: "power2.out" });
        gsap.to(modal, { autoAlpha: 0, scale: 0.95, duration: CC.a11y.dur(0.35), ease: "power2.out" });
    }

    function enterReady() {
        setDialogState("ready");
        status.textContent = "";
        if (minCount === maxCount) {
            setControlEnabled(false);
            goBtn.disabled = true;
        } else {
            setControlEnabled(true);
            if (document.activeElement !== heavyAtBox) countBox.focus();
        }
    }

    function enterRefused() {
        setDialogState("refused");
        status.textContent =
            "This mesh still has holes the repair couldn't close, so it can't be simplified " +
            "safely. You can keep the original.";
        setControlEnabled(false);
        goBtn.hidden = true;
    }

    async function releaseToken(entry, tries = 0) {
        if (!entry || !CC.compute || CC.compute.degraded) return;
        try {
            await CC.compute.run("release", { token: entry.token });
        } catch (err) {
            if (tries < 30 && err && err.message === "CC.compute is busy") {
                await new Promise((resolve) => setTimeout(resolve, 100));
                await releaseToken(entry, tries + 1);
            } else if (err) {
                console.warn(err);
            }
        }
    }

    function adoptRepairedModel() {
        if (CC.pieces.length !== 1) return;
        model = CC.pieces[0];
        original = Math.round(triCount(model));
        maxCount = original;
        minCount = Math.min(10_000, original);
        count = Math.min(maxCount, Math.max(minCount, count));
        fillSentence();
        render();
    }

    function swapInResult(piece, arrays, stats, target) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(arrays.vertProperties, 3));
        geometry.setIndex(new THREE.BufferAttribute(arrays.triVerts, 1));
        const fresh = new THREE.Mesh(geometry, piece.material);
        fresh.name = piece.name;
        fresh.visible = piece.visible;
        fresh.userData = Object.assign({}, piece.userData);
        fresh.position.copy(piece.position);
        fresh.rotation.copy(piece.rotation);
        fresh.scale.copy(piece.scale);

        const before = Math.round(triCount(piece));
        CC.history.capture();
        CC.scene.remove(piece);
        CC.scene.add(fresh);
        CC.pieces.splice(CC.pieces.indexOf(piece), 1, fresh);
        window.dispatchEvent(new CustomEvent("curvecut:pieces-changed", { detail: { source: "simplify" } }));
        if (CC.scheduleWatertightCheck) CC.scheduleWatertightCheck(fresh);

        const after = Math.round(triCount(fresh));
        geometry.computeBoundingBox();
        const size = new THREE.Vector3();
        geometry.boundingBox.getSize(size);
        CC.showStats(fresh.name, after, size);

        if (stats.floorReached) {
            CC.toast(`This shape can't go below about ${after.toLocaleString()} triangles without ` +
                `visible damage — simplified to ${after.toLocaleString()}.`);
        } else {
            CC.toast(`Simplified: ${before.toLocaleString()} → ${after.toLocaleString()} triangles ` +
                `(asked ${target.toLocaleString()}).`);
        }
        writeLast(target);
        return fresh;
    }

    async function simplifyInWorker(piece, target) {
        const primed = [];
        const primeOnce = async () => {
            const payload = await CC.compute.geometryPayloadAsync(piece.geometry);
            throwIfCancelled();
            const token = `density-${++primeSerial}`;
            await CC.compute.run("prime", { token, geometry: payload, scale: 1 },
                { transfer: [payload.vertProperties.buffer, payload.triVerts.buffer] });
            primed.push({ token });
            throwIfCancelled();
            return token;
        };

        // one finally releases every token primed here, whichever await a cancel lands on
        try {
            let token;
            try {
                token = await primeOnce();
            } catch (err) {
                if (err && err.name === "ComputeCancelled") throw err;
                if (err && err.message === "CC.compute is busy") throw err;
                throw new Error("not-watertight");
            }
            throwIfCancelled();
            let result;
            try {
                result = await CC.compute.requestSimplify(token, target);
            } catch (err) {
                if (err && typeof err.message === "string"
                    && err.message.startsWith("Unknown compute cache token")) {
                    token = await primeOnce();
                    throwIfCancelled();
                    result = await CC.compute.requestSimplify(token, target);
                } else {
                    throw err;
                }
            }
            throwIfCancelled();
            return result;
        } finally {
            for (const entry of primed) await releaseToken(entry);
        }
    }

    async function apply() {
        if (dialogState !== "ready" || minCount >= maxCount) return;
        const target = count;
        const piece = model;
        if (!piece || CC.pieces[0] !== piece) { hide(); return; }

        const op = CC.ops.begin("simplify");
        if (!op) {
            CC.toast("Another operation is still running — one moment.");
            return;
        }

        applying = true;
        cancelRequested = false;
        setDialogState("applying");
        setControlEnabled(false);
        goBtn.disabled = true;
        goBtn.textContent = "Simplifying…";
        CC.progress.show("Simplifying the model…");

        try {
            let result;
            let stats;
            let arrays;

            if (CC.compute && !CC.compute.degraded) {
                try {
                    result = await simplifyInWorker(piece, target);
                    stats = result.stats;
                    arrays = result;
                } catch (err) {
                    if (err && err.name === "ComputeCancelled") return;
                    if (err && err.name === "ComputeSuperseded") return;
                    if (cancelRequested) return;
                    if (err && typeof err.message === "string" && err.message === "CC.compute is busy") {
                        CC.toast("Another operation is still running — one moment.");
                        return;
                    }
                    const msg = err && err.message;
                    if (msg === "not-watertight" || (typeof msg === "string" && msg.includes("not-watertight"))) {
                        CC.toast("This model isn't watertight, so it can't be simplified safely — keeping the original.");
                        return;
                    }
                    CC.toast("Simplification failed — keeping the original.");
                    console.error(err);
                    return;
                }
            } else {
                await CutCore.init();
                await new Promise((resolve) => setTimeout(resolve, 40));
                if (!op.alive() || CC.pieces[0] !== piece) {
                    CC.toast("The model changed — simplification was skipped.");
                    return;
                }
                if (cancelRequested) return;
                let slim;
                try {
                    slim = CutCore.simplifyToTarget(piece.geometry, target);
                } catch (err) {
                    if (err && err.message === "not-watertight") {
                        CC.toast("This model isn't watertight, so it can't be simplified safely — keeping the original.");
                    } else {
                        CC.toast("Simplification failed — keeping the original.");
                        console.error(err);
                    }
                    return;
                }
                stats = slim.userData.simplifyStats;
                arrays = {
                    vertProperties: slim.getAttribute("position").array,
                    triVerts: slim.getIndex().array,
                };
                if (stats.unchanged) slim.dispose();
            }

            if (cancelRequested) return;

            if (!op.alive() || CC.pieces.length !== 1 || CC.pieces[0] !== piece) {
                CC.toast("The model changed — simplification was skipped.");
                return;
            }

            if (stats.unchanged) {
                CC.toast(`Already at or under ${target.toLocaleString()} triangles — nothing changed.`);
                return;
            }

            swapInResult(piece, arrays, stats, target);
        } catch (err) {
            if (err && (err.name === "ComputeCancelled" || err.name === "ComputeSuperseded")) return;
            CC.toast("Simplification failed — keeping the original.");
            console.error(err);
        } finally {
            applying = false;
            cancelRequested = false;
            CC.ops.end(op);
            CC.progress.hide();
            goBtn.textContent = "Apply";
            hide();
        }
    }

    function onKeep() {
        if (applying) {
            cancelRequested = true;
            if (CC.compute && !CC.compute.degraded) CC.compute.cancelSimplify();
            return;
        }
        hide();
    }

    slider.addEventListener("input", () => {
        if (dialogState !== "ready" || minCount >= maxCount) return;
        const pos = Number(slider.value);
        if (pos <= 0) count = minCount;
        else if (pos >= 1000) count = maxCount;
        else count = math.snap(math.countAt(pos, minCount, maxCount));
        count = Math.min(maxCount, Math.max(minCount, count));
        render();
    });

    countBox.addEventListener("change", commitCount);
    countBox.addEventListener("blur", commitCount);
    countBox.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            commitCount();
        }
    });

    function commitCount() {
        if (dialogState !== "ready") return;
        const parsed = parseDigits(countBox.value);
        if (parsed === null) {
            render();
            return;
        }
        count = Math.min(maxCount, Math.max(minCount, parsed));
        render();
    }

    heavyAtBox.addEventListener("change", commitHeavyAt);
    heavyAtBox.addEventListener("blur", commitHeavyAt);
    heavyAtBox.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            commitHeavyAt();
        }
    });

    function commitHeavyAt() {
        const parsed = parseDigits(heavyAtBox.value);
        if (parsed === null || parsed === 0) {
            writeHeavyAt("0");
            heavyAtBox.value = "0";
            return;
        }
        writeHeavyAt(String(parsed));
        heavyAtBox.value = parsed.toLocaleString();
    }

    keepBtn.addEventListener("click", onKeep);
    goBtn.addEventListener("click", () => { if (!goBtn.disabled) apply(); });
    overlay.addEventListener("click", onKeep);
    window.addEventListener("keydown", (e) => {
        if (open && e.key === "Escape") onKeep();
    });

    window.addEventListener("curvecut:repair-checked", (event) => {
        if (!open || dialogState !== "checking") return;
        const detail = event.detail || {};
        if (CC.pieces.length !== 1 || detail.model !== CC.pieces[0]) return;
        model = CC.pieces[0];
        if (detail.watertight === false) enterRefused();
        else enterReady();
    });

    window.addEventListener("curvecut:model-loaded", () => {
        if (open && !applying) hide();
    });

    window.addEventListener("curvecut:pieces-changed", (event) => {
        const detail = event.detail || {};
        if (open && detail.source === "repair") {
            adoptRepairedModel();
            return;
        }
        if (open && !applying) hide();

        const piece = CC.pieces[0];
        if (CC.pieces.length !== 1 || !piece) return;
        if (piece.userData.simplifyPrompted) return;
        piece.userData.simplifyPrompted = true;
        const heavyAt = readHeavyAt();
        if (heavyAt <= 0) return;
        if (triCount(piece) <= heavyAt) return;
        show(piece, detail.source);
    });

    CC.density = {
        math,
        isOpen: () => open,
        state: () => (applying ? "applying" : dialogState),
    };
})();