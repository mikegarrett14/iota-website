/**
 * IOTA MEDIA — Funnel Logic
 * Handles multi-step form: navigation, validation, submission, and routing.
 * Reads CONFIG from the campaign's config.js (loaded before this script).
 */

(function () {
  "use strict";

  // ── STATE ──────────────────────────────────────────────────────────────────
  let currentStep = 1;
  const formData = {};

  // Intro-video and form state
  let videoEnded = false;      // true once the intro video has played through
  let incomeSelected = false;  // true once the visitor picks an income band
  let teamSizeAsked = false;   // true when this campaign shows the team-size step
  let repMinimumMet = null;    // true/false once a team size is picked, else null
  let funnelPlayer = null;     // YouTube IFrame API player instance
  let completionPoll = null;   // interval that watches for near-end completion

  // ── UTM CAPTURE ───────────────────────────────────────────────────────────
  (function captureUtmParams() {
    const params = new URLSearchParams(window.location.search);
    ["utm_source", "utm_medium", "utm_campaign", "utm_content"].forEach(function (key) {
      const value = params.get(key);
      if (value) formData[key] = value;
    });
  })();

  // ── INIT ───────────────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", function () {
    initFunnelVideo();
    initIndustryOptions();
    initTeamSizeOptions();
    initIncomeOptions();
    showStep(1);
  });

  // ── INTRO VIDEO ───────────────────────────────────────────────────────────
  // Builds the YouTube player, autoplays it muted, and wires up the events that
  // fade out the docked mini-player once it plays through.
  function initFunnelVideo() {
    const container = document.getElementById("funnel-video");
    const url = CONFIG.assets.funnelVideoEmbedUrl;

    // No intro video on this page/campaign (empty funnelVideoEmbedUrl or no
    // video container) → nothing to watch, so treat it as already finished.
    if (!container || !url) {
      videoEnded = true;
      return;
    }

    const placeholder = document.getElementById("funnel-video-placeholder");
    if (placeholder) placeholder.remove();

    const iframe = document.createElement("iframe");
    iframe.id = "funnel-player";
    iframe.src = url + "&enablejsapi=1&playsinline=1&rel=0";
    iframe.allow = "autoplay; fullscreen";
    iframe.allowFullscreen = true;

    const badge = document.createElement("div");
    badge.className = "funnel-video-badge";
    badge.textContent = "Keep watching 👀";

    // Expand control — lets a docked viewer pop the video out to full size,
    // and a close control to shrink it back into the corner.
    const expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "funnel-video-expand";
    expandBtn.setAttribute("aria-label", "Watch full screen");
    expandBtn.innerHTML = '<span aria-hidden="true">⤢</span> Full screen';
    expandBtn.onclick = window.expandFunnelVideo;

    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "funnel-video-collapse";
    collapseBtn.setAttribute("aria-label", "Minimize video");
    collapseBtn.innerHTML = '<span aria-hidden="true">✕</span>';
    collapseBtn.onclick = window.collapseFunnelVideo;

    container.appendChild(iframe);
    container.appendChild(badge);
    container.appendChild(expandBtn);
    container.appendChild(collapseBtn);

    // The IFrame API calls this global once it finishes loading.
    window.onYouTubeIframeAPIReady = function () {
      funnelPlayer = new YT.Player("funnel-player", {
        events: {
          onStateChange: function (e) {
            if (e.data === YT.PlayerState.ENDED) {
              markVideoEnded();
            } else if (e.data === YT.PlayerState.PLAYING) {
              startCompletionPoll();
            }
          },
        },
      });
    };

    const apiScript = document.createElement("script");
    apiScript.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(apiScript);
  }

  // Backstop for the ENDED event: some browsers don't fire it reliably, so we
  // also treat "watched to ~98%" as complete.
  function startCompletionPoll() {
    if (completionPoll || videoEnded) return;
    completionPoll = setInterval(function () {
      if (!funnelPlayer || typeof funnelPlayer.getDuration !== "function") return;
      const dur = funnelPlayer.getDuration();
      const cur = funnelPlayer.getCurrentTime();
      if (dur > 0 && cur / dur >= 0.98) {
        markVideoEnded();
      }
    }, 1000);
  }

  function markVideoEnded() {
    if (videoEnded) return;
    videoEnded = true;
    if (completionPoll) {
      clearInterval(completionPoll);
      completionPoll = null;
    }
    updateBlueprintButton();

    // Once watched, fade out the mini-player (docked or expanded) to declutter.
    const outer = document.getElementById("funnel-video-outer");
    if (outer && (outer.classList.contains("docked") || outer.classList.contains("expanded"))) {
      outer.classList.add("done");
      setTimeout(function () { outer.style.display = "none"; }, 500);
    }
  }

  // ── VIDEO DOCKING ─────────────────────────────────────────────────────────
  // Once the visitor advances past the name step, shrink the video into a
  // corner so it keeps playing while they fill things out.
  function dockVideo() {
    if (videoEnded) return;
    const outer = document.getElementById("funnel-video-outer");
    if (outer && !outer.classList.contains("docked")) {
      outer.classList.add("docked");
    }
  }

  // Pop the docked mini-player out to a large, centred view so the visitor can
  // watch full size while they wait, then shrink it back to the corner.
  window.expandFunnelVideo = function () {
    const outer = document.getElementById("funnel-video-outer");
    if (!outer) return;
    outer.classList.remove("docked");
    outer.classList.add("expanded");
  };

  window.collapseFunnelVideo = function () {
    const outer = document.getElementById("funnel-video-outer");
    if (!outer || videoEnded) return;
    outer.classList.remove("expanded");
    outer.classList.add("docked");
  };

  // ── FINAL CTA (blueprint submit) ──────────────────────────────────────────
  // Shown (and clickable) once an income is picked.
  function updateBlueprintButton() {
    const btn = document.getElementById("blueprint-submit");
    const hint = document.getElementById("video-lock-hint");
    if (!btn) return;

    if (!incomeSelected || (teamSizeAsked && repMinimumMet === null)) {
      btn.style.display = "none";
      if (hint) hint.style.display = "none";
      return;
    }

    // The video no longer gates the button; submitting navigates away, which
    // is what takes the video off screen.
    btn.style.display = "block";
    btn.classList.remove("cta-btn--locked");
    if (hint) hint.style.display = "none";
  }

  // ── INDUSTRY OPTIONS (Step 4) ─────────────────────────────────────────────
  function initIndustryOptions() {
    const btns = document.querySelectorAll("#industry-options .option-btn");
    const otherWrap = document.getElementById("industry-other-wrap");
    if (!btns.length) return;

    btns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        btns.forEach(function (b) { b.classList.remove("selected"); });
        btn.classList.add("selected");
        formData.industry = btn.dataset.value;
        if (btn.dataset.value === "other") {
          otherWrap.style.display = "block";
          document.getElementById("industry-continue").style.display = "block";
          document.getElementById("industry-other").focus();
        } else {
          otherWrap.style.display = "none";
          formData.industryOther = "";
          btn.classList.add("selected");
          setTimeout(function () { goToStep(currentStep + 1); }, 220);
        }
      });
    });
  }

  // ── BUILD TEAM SIZE OPTIONS ───────────────────────────────────────────────
  // Only appears on campaigns whose config defines `routing.teamSizeOptions`
  // AND whose form has a #team-size-options container. Campaigns without both
  // skip the step entirely and score on income alone.
  function initTeamSizeOptions() {
    const container = document.getElementById("team-size-options");
    const options = CONFIG.routing.teamSizeOptions;
    if (!container || !options || !options.length) return;

    teamSizeAsked = true;

    options.forEach(function (opt) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn";
      btn.textContent = opt.label;
      btn.dataset.value = opt.value;

      btn.addEventListener("click", function () {
        formData.team_size = opt.label;
        formData.teamSizeValue = opt.value;
        repMinimumMet = opt.meetsRepMinimum === true;

        container.querySelectorAll(".option-btn").forEach(function (b) {
          b.classList.remove("selected");
        });
        btn.classList.add("selected");

        setTimeout(function () { goToStep(currentStep + 1); }, 220);
      });

      container.appendChild(btn);
    });
  }

  // ── LEAD SCORE ────────────────────────────────────────────────────────────
  // Starts from the income band's colour, then applies the rep-count gate:
  // a team under 10 active reps drops to red, but only below the $500k bands
  // (which score green and qualify on income alone).
  // Campaigns with routing.scoreMatrix score by income band x industry group x
  // team size instead (see campaigns/main/config.js).
  function computeLeadScore() {
    var m = CONFIG.routing.scoreMatrix;
    if (m && formData.incomeBand) {
      var group = "other";
      Object.keys(m.industryGroups || {}).forEach(function (g) {
        if (m.industryGroups[g].indexOf(formData.industry) !== -1) group = g;
      });
      var row = (m.scores[formData.incomeBand] || {})[group];
      var cell = row && row[repMinimumMet === false ? "small" : "big"];
      if (cell) return cell;
    }
    let score = formData.incomeScore;
    if (score !== "green" && repMinimumMet === false) score = "red";
    return score;
  }

  // ── BUILD INCOME OPTIONS (final step) ─────────────────────────────────────
  function initIncomeOptions() {
    const container = document.getElementById("income-options");
    if (!container) return;

    CONFIG.routing.incomeOptions.forEach(function (opt) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn";
      btn.textContent = opt.label;
      btn.dataset.value = opt.value;
      btn.dataset.intent = opt.intent;

      btn.addEventListener("click", function () {
        formData.incomeLabel = opt.label;
        formData.incomeValue = opt.value;
        formData.intent = opt.intent;
        formData.incomeScore = opt.score;
        formData.incomeBand = opt.band;

        // Visual feedback, then reveal the final CTA.
        document.querySelectorAll("#income-options .option-btn").forEach(function (b) {
          b.classList.remove("selected");
        });
        btn.classList.add("selected");

        incomeSelected = true;
        updateBlueprintButton();
      });

      container.appendChild(btn);
    });
  }

  // ── STEP NAVIGATION ───────────────────────────────────────────────────────
  function showStep(n) {
    document.querySelectorAll(".step").forEach(function (el) {
      el.classList.add("hidden");
    });
    const target = document.getElementById("step-" + n);
    if (target) {
      target.classList.remove("hidden");
    }
    currentStep = n;
    clearError();

    // Fire GA4 event when a new step is reached
    if (typeof gtag === "function") {
      gtag("event", "funnel_step_view", { step_number: n });
    }
  }

  function goToStep(n) {
    if (n > currentStep && !validateStep(currentStep)) return;
    // Any forward move means they're filling out the form — dock the video.
    if (n >= 2) dockVideo();
    showStep(n);
  }

  // ── VALIDATION ────────────────────────────────────────────────────────────
  // Validates by which fields are present in the current step, not by step
  // number — so campaigns can reorder steps (e.g. ask email before name)
  // without this logic breaking. Steps that only contain one of these fields
  // just run that one check.
  function validateStep(n) {
    clearError();
    const stepEl = document.getElementById("step-" + n);
    if (!stepEl) return true;
    const inStep = function (id) { return !!stepEl.querySelector("#" + id); };

    // Name (first + last)
    if (inStep("first-name") || inStep("last-name")) {
      const first = val("first-name");
      const last  = val("last-name");
      if (!first || !last) {
        showError("Please enter your first and last name.");
        if (!first) document.getElementById("first-name").classList.add("error");
        if (!last)  document.getElementById("last-name").classList.add("error");
        return false;
      }
      formData.firstName = first;
      formData.lastName  = last;
    }

    // Email
    if (inStep("email")) {
      const email = val("email");
      if (!email || !isValidEmail(email)) {
        showError("Please enter a valid email address.");
        document.getElementById("email").classList.add("error");
        return false;
      }
      formData.email = email;
    }

    // Phone
    if (inStep("phone")) {
      const phone = val("phone");
      if (!phone || phone.replace(/\D/g, "").length < 7) {
        showError("Please enter a valid phone number.");
        document.getElementById("phone").classList.add("error");
        return false;
      }
      formData.phone = phone;
    }

    // Team size
    if (inStep("team-size-options")) {
      if (repMinimumMet === null) {
        showError("Please select your team size.");
        return false;
      }
    }

    // Industry
    if (inStep("industry-options")) {
      if (!formData.industry) {
        showError("Please select your industry.");
        return false;
      }
      if (formData.industry === "other") {
        const other = val("industry-other");
        if (!other) {
          showError("Please specify your industry.");
          document.getElementById("industry-other").classList.add("error");
          return false;
        }
        formData.industryOther = other;
      }
    }

    return true;
  }

  // ── FORM SUBMIT ───────────────────────────────────────────────────────────
  window.submitForm = function () {
    // Guard: never submit until an income is chosen.
    if (!incomeSelected) return;
    if (teamSizeAsked && repMinimumMet === null) return;

    const leadScore = computeLeadScore();
    formData.recruiting_season = leadScore;

    // Campaigns that opt in report intent by score, so "high" always means
    // "this lead gets the booking calendar" (see routing at the end of this
    // function). Campaigns without the flag keep the income band's own intent.
    if (CONFIG.routing.intentFollowsScore) {
      formData.intent = leadScore === "red" ? "low" : "high";
    }

    // Fire GA4 conversion event
    if (typeof gtag === "function") {
      gtag("event", "form_submit", { intent: formData.intent });
    }

    // Fire Meta Pixel Lead event. Campaigns with metaLeadTargetIndustryOnly
    // send the standard Lead for anyone in a D2D or insurance industry (every
    // option except "Other"), whatever their score, so ads optimising on Lead
    // learn from the right industries. Industry = "Other" gets a separate
    // custom event so the volume is still visible.
    // The thank-you page reads iotaLeadQualified (yellow/green) to fire
    // QualifiedBooking.
    var inTargetIndustry = formData.industry !== "other";
    var metaQualified = leadScore !== "red" && inTargetIndustry;
    try { localStorage.setItem("iotaLeadQualified", metaQualified ? "1" : "0"); } catch (e) {}
    // Campaigns with metaLeadQualifiedOnly send Lead only for yellow/green
    // leads in a target industry, so Meta learns from qualified leaders
    // instead of every form fill. Green leads with 25+ reps also fire
    // TopLeader so that audience can be built and optimised on later.
    if (typeof fbq === "function") {
      var sendLead = CONFIG.routing.metaLeadQualifiedOnly
        ? metaQualified
        : (!CONFIG.routing.metaLeadTargetIndustryOnly || inTargetIndustry);
      if (sendLead) {
        fbq("track", "Lead", { lead_score: leadScore });
      } else {
        fbq("trackCustom", "UnqualifiedLead", { lead_score: leadScore });
      }
      // One custom event per colour (GreenLead, YellowLead, OrangeLead, RedLead)
      // so ads can later optimise on, or build audiences from, one colour.
      if (CONFIG.routing.metaColorEvents) {
        fbq("trackCustom", leadScore.charAt(0).toUpperCase() + leadScore.slice(1) + "Lead",
          { lead_score: leadScore, industry: formData.industry });
      }
      var bigTeam = formData.teamSizeValue === "25_49" || formData.teamSizeValue === "50_plus";
      if (CONFIG.routing.metaLeadQualifiedOnly && leadScore === "green" && inTargetIndustry && bigTeam) {
        fbq("trackCustom", "TopLeader");
      }
    }

    // Persist to localStorage so the destination page can personalise
    try { localStorage.setItem("iotaLead", JSON.stringify(formData)); } catch (e) {}

    // Fire-and-forget POST to webhook if configured
    const endpoint = CONFIG.integrations.formWebhookUrl;
    if (endpoint) {
      const payload = Object.assign({}, formData);
      delete payload.incomeScore;
      delete payload.incomeBand;
      // Other industry always scores red regardless of income or team size,
      // unless the campaign scores it through routing.scoreMatrix.
      // Payload only — it doesn't change which page the lead lands on.
      if (payload.industry === "other" && !CONFIG.routing.scoreMatrix) {
        payload.recruiting_season = "red";
      }
      // Send the typed value so GHL shows the real industry name
      if (payload.industry === "other" && payload.industryOther) {
        payload.industry = payload.industryOther;
      }
      delete payload.industryOther;
      // The call time promised on the thank-you page, for the first text.
      if (CONFIG.setupCall) payload.call_when = CONFIG.setupCall.when();

      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(function () {
        // Silently continue — don't block the user on a network error
      });

      // Campaigns with leadAlertUrl also ring the closer's phone directly.
      if (CONFIG.integrations.leadAlertUrl) {
        var tz = "";
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
        fetch(CONFIG.integrations.leadAlertUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.assign({}, payload, { tz: tz })),
          keepalive: true,
        }).catch(function () {});
      }
    }

    // Routing runs off the lead score, not the income band on its own.
    // Red never sees a calendar; yellow and green both get the offer page.
    // Campaigns that still score orange keep their separate low-intent page.
    var page;
    var pages = CONFIG.routing.offerPages;
    if (pages && pages[leadScore]) {
      page = pages[leadScore];
    } else if (leadScore === "red") {
      page = CONFIG.routing.offerPageUnqualified;
    } else if (leadScore === "orange" && CONFIG.routing.offerPageLowIntent) {
      page = CONFIG.routing.offerPageLowIntent;
    } else {
      page = CONFIG.routing.offerPage;
    }
    window.location.href = page + "?fn=" + encodeURIComponent(formData.firstName);
  };

  // ── EXPOSE NAVIGATION TO HTML ─────────────────────────────────────────────
  window.nextStep = function (from) { goToStep(from + 1); };
  window.prevStep = function (from) { showStep(from - 1); };

  // ── HELPERS ───────────────────────────────────────────────────────────────
  function val(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : "";
  }

  function isValidEmail(str) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str);
  }

  function showError(msg) {
    const el = document.getElementById("error-msg");
    if (el) el.textContent = msg;
  }

  function clearError() {
    const el = document.getElementById("error-msg");
    if (el) el.textContent = "";
    document.querySelectorAll(".error").forEach(function (el) {
      el.classList.remove("error");
    });
  }
})();
