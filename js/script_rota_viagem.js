(() => {
  "use strict";
  const form = document.getElementById("form-travel");
  const button = document.getElementById("submit-travel");
  const buttonLabel = button.querySelector(".button-label");
  const message = document.getElementById("form-message");
  const choices = document.getElementById("route-choices");
  const selectors = ["route-start", "route-end"].map(id => document.getElementById(id));
  const result = document.getElementById("route-result");
  const hosted = location.hostname.endsWith(".vercel.app");
  const sameOrigin = new URL("./api/mapa", location.href);
  const settings = {
    search: "https://photon.komoot.io/api/",
    route: "https://routing.openstreetmap.de/routed-car/route/v1/driving/"
  };
  const distanceFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
  const cache = new Map();
  let locations = null, busy = false, lastRoute = 0;

  function alertUser(text = "") {
    message.textContent = text;
    message.hidden = !text;
  }

  function clearResult() {
    result.hidden = true;
    delete result.dataset.durationSeconds;
    delete result.dataset.distanceMeters;
  }

  function reset() {
    locations = null;
    choices.hidden = true;
    selectors.forEach(select => { select.disabled = true; select.replaceChildren(); });
    buttonLabel.textContent = "Buscar locais";
    clearResult();
    alertUser();
  }

  function setBusy(value, label) {
    busy = value;
    button.disabled = value;
    button.classList.toggle("is-loading", value);
    form.setAttribute("aria-busy", String(value));
    for (const input of [form.elements.partida, form.elements.chegada]) input.readOnly = value;
    selectors.forEach(select => { select.disabled = value || !locations; });
    buttonLabel.textContent = label;
  }

  function clean(text) {
    return text.trim().replace(/\s+/g, " ");
  }

  function comparable(text) {
    return clean(text).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
  }

  async function request(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { "Accept": "application/json" },
        credentials: "omit"
      });
      if (response.status === 429) throw new Error("O serviço está ocupado. Aguarde um pouco e tente de novo.");
      if (!response.ok && response.status !== 400) throw new Error("O serviço de mapas está indisponível. Tente de novo em instantes.");
      const data = await response.json();
      if (!response.ok && !["NoRoute","NoSegment"].includes(data?.code)) throw new Error("O serviço não aceitou a consulta. Confira os locais e tente de novo.");
      return data;
    } catch (error) {
      if (error.name === "AbortError" || error instanceof TypeError) throw new Error("Não consegui conectar ao serviço de mapas. Confira a internet e tente novamente.");
      if (error instanceof SyntaxError) throw new Error("O serviço de mapas não devolveu um resultado válido. Tente novamente.");
      throw error;
    } finally { clearTimeout(timer); }
  }

  // Queries run only when submitted. No autocomplete requests; cache lasts for this page only.
  async function findPlaces(query) {
    const key = comparable(query);
    if (cache.has(key)) return cache.get(key);
    const url = new URL(hosted ? sameOrigin : settings.search);
    if (hosted) url.searchParams.set("type","search");
    url.searchParams.set("q", query);
    url.searchParams.set("limit", "5");
    const data = await request(url);
    if (!Array.isArray(data?.features)) throw new Error("A busca de locais não está disponível agora. Tente novamente.");
    const entries = new Map();
    for (const feature of data.features) {
      if (feature?.geometry?.type !== "Point") continue;
      const values = feature.geometry.coordinates;
      if (!Array.isArray(values)) continue;
      const [lon,lat] = values;
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon)>180 || Math.abs(lat)>90) continue;
      const p = feature.properties || {};
      const street = [p.street,p.housenumber].filter(v => typeof v === "string" && v.trim()).join(", ");
      const label = [...new Set([p.name,street,p.district,p.city,p.county,p.state,p.country].filter(v => typeof v === "string" && v.trim()).map(v=>v.trim()))].join(" · ").slice(0,240);
      if (!label || entries.has(label)) continue;
      entries.set(label, { label, lon, lat });
      if (entries.size >= 5) break;
    }
    const places = [...entries.values()];
    if (places.length) {
      if (cache.size >= 30) cache.delete(cache.keys().next().value);
      cache.set(key, places);
    }
    return places;
  }

  function showChoices(sets) {
    locations = sets;
    sets.forEach((places, index) => {
      const select = selectors[index];
      select.replaceChildren(new Option("Escolha um local", ""));
      for (const [i,place] of places.entries()) select.add(new Option(place.label, String(i)));
      if (places.length === 1) select.value = "0";
    });
    choices.hidden = false;
  }

  function durationText(seconds) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return hours ? hours + " h" + (rest ? " " + rest + " min" : "") : minutes + " min";
  }

  function showResult(stats, from, to) {
    document.getElementById("route-duration").textContent = durationText(stats.duration);
    document.getElementById("route-distance").textContent = distanceFormat.format(stats.distance / 1000) + " km";
    document.getElementById("route-from-label").textContent = from.label;
    document.getElementById("route-to-label").textContent = to.label;
    result.dataset.durationSeconds = String(stats.duration);
    result.dataset.distanceMeters = String(stats.distance);
    result.hidden = false;
    result.focus();
    document.dispatchEvent(new CustomEvent("trilhe-route", {detail:{seconds:stats.duration}}));
  }

  async function drive(from,to) {
    const wait = Math.max(0, 1050 - (performance.now() - lastRoute));
    if (lastRoute && wait) await new Promise(resolve => setTimeout(resolve, wait));
    lastRoute = performance.now();
    const coordinates = from.lon.toFixed(6) + "," + from.lat.toFixed(6) + ";" + to.lon.toFixed(6) + "," + to.lat.toFixed(6);
    const api = new URL(sameOrigin);
    api.search = new URLSearchParams({type:"route",fromLon:from.lon.toFixed(6),fromLat:from.lat.toFixed(6),toLon:to.lon.toFixed(6),toLat:to.lat.toFixed(6)}).toString();
    const data = await request(hosted ? api : settings.route + coordinates + "?overview=false&steps=false&radiuses=5000;5000");
    if (data?.code === "NoRoute" || data?.code === "NoSegment") throw new Error("Não achei um trajeto de carro entre esses locais. Tente escolher outro ponto.");
    const stats = data?.routes?.[0];
    if (data?.code !== "Ok" || !Number.isFinite(stats?.duration) || stats.duration <= 0 || !Number.isFinite(stats?.distance) || stats.distance <= 0) {
      throw new Error("O serviço não devolveu um trajeto válido. Confira os locais e tente novamente.");
    }
    return stats;
  }

  form.addEventListener("input", event => {
    if (busy) return;
    if (event.target === form.elements.partida || event.target === form.elements.chegada) reset();
    else if (selectors.includes(event.target)) { clearResult(); alertUser(); }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    clearResult();
    alertUser();
    if (!locations) {
      const terms = [form.elements.partida,form.elements.chegada].map(input => clean(input.value));
      if (terms.some(term => term.length < 3)) {
        alertUser("Digite pelo menos 3 caracteres para cada local.");
        (terms[0].length < 3 ? form.elements.partida : form.elements.chegada).focus();
        return;
      }
      if (comparable(terms[0]) === comparable(terms[1])) {
        alertUser("A partida e o destino precisam ser diferentes.");
        form.elements.chegada.focus();
        return;
      }
      setBusy(true,"Buscando locais…");
      let focusTarget = button;
      try {
        const from = await findPlaces(terms[0]);
        if (!from.length) { focusTarget = form.elements.partida; throw new Error("Não encontrei a partida. Tente incluir o estado ou um ponto de referência."); }
        const to = await findPlaces(terms[1]);
        if (!to.length) { focusTarget = form.elements.chegada; throw new Error("Não encontrei o destino. Tente incluir o estado ou um ponto de referência."); }
        showChoices([from,to]);
        focusTarget = selectors.find(select => !select.value) || button;
      } catch (error) { alertUser(error.message); }
      finally { setBusy(false,locations ? "Calcular tempo de carro" : "Buscar locais"); focusTarget.focus(); }
      return;
    }

    if (selectors.some(select => !select.value)) {
      alertUser("Confirme a partida e o destino para calcular.");
      selectors.find(select => !select.value).focus();
      return;
    }
    const [from,to] = locations.map((set,index) => set[Number(selectors[index].value)]);
    if (!from || !to || (Math.abs(from.lon - to.lon) < .000001 && Math.abs(from.lat - to.lat) < .000001)) {
      alertUser("Escolha dois locais diferentes.");
      selectors[1].focus();
      return;
    }
    setBusy(true,"Calculando rota…");
    try { showResult(await drive(from,to),from,to); }
    catch (error) { alertUser(error.message); }
    finally { setBusy(false,"Calcular tempo de carro"); if (result.hidden) button.focus(); }
  });
})();
