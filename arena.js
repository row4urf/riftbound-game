(() => {
  const overlay = document.getElementById("arenaOverlay");
  const canvas = document.getElementById("arenaCanvas");
  const ctx = canvas.getContext("2d");
  const stage = document.querySelector(".arena-stage");
  const keys = new Set();
  const world = { width: 2200, height: 1500, centerX: 1100, centerY: 750 };
  const weapons = [
    { name: "Pulse rifle", rank: 1, damage: 23, range: 520, delay: 0.3, clip: 30 },
    { name: "Burst rifle", rank: 2, damage: 30, range: 600, delay: 0.48, clip: 24 },
    { name: "Rift cannon", rank: 3, damage: 43, range: 650, delay: 0.72, clip: 12 }
  ];
  const names = ["KiteRunner", "PixelRogue", "EchoVex", "MossByte", "SolarFlare", "DriftKing",
    "CloudNine", "RiftRider", "JunoRush", "CopperFox", "GhostFern", "Starling"];
  const colors = ["#ff8966", "#a679ff", "#ffcb5c", "#62e0bd", "#f76bbb", "#7bb5ff",
    "#e7a5ff", "#a9df69", "#ff9fbd", "#f0e57d", "#73eaff", "#de7cff"];
  const game = {
    active: false, frame: 0, lastTime: 0, elapsed: 0, width: 1, height: 1, dpr: 1,
    player: null, bots: [], bullets: [], loot: [], camera: { x: world.centerX, y: world.centerY },
    stormRadius: 690, stormWait: 18, kills: 0, firing: false, sprinting: false,
    moveX: 0, moveY: 0, pointerX: 0, pointerY: 0, toastTimer: 0, mode: "Solo"
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const random = (min, max) => min + Math.random() * (max - min);
  const aliveBots = () => game.bots.filter(bot => bot.alive);

  function resize() {
    if (!game.active) return;
    const rect = stage.getBoundingClientRect();
    game.width = Math.max(1, rect.width);
    game.height = Math.max(1, rect.height);
    game.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(game.width * game.dpr);
    canvas.height = Math.round(game.height * game.dpr);
    ctx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0);
  }

  function makeBot(index) {
    const angle = random(0, Math.PI * 2);
    const radius = random(170, 625);
    return {
      name: `${names[index % names.length]}-${String(index + 1).padStart(2, "0")}`, color: colors[index % colors.length],
      x: clamp(world.centerX + Math.cos(angle) * radius, 45, world.width - 45),
      y: clamp(world.centerY + Math.sin(angle) * radius, 45, world.height - 45),
      hp: 100, shield: Math.random() < 0.62 ? 50 : 0, alive: true,
      speed: random(105, 145), rank: Math.random() < 0.18 ? 2 : 1,
      cooldown: random(0.2, 1.4), wander: 0, goal: null, strafe: Math.random() < 0.5 ? -1 : 1
    };
  }

  function makeLoot(x, y, forcedKind) {
    const roll = Math.random();
    const kind = forcedKind || (roll < 0.27 ? "medkit" : roll < 0.52 ? "shield" : roll < 0.72 ? "ammo" : "weapon");
    const rank = kind === "weapon" ? (Math.random() < 0.18 ? 3 : 2) : 0;
    game.loot.push({ x, y, kind, rank, pulse: random(0, Math.PI * 2) });
  }

  function newMatch(mode) {
    game.mode = mode || "Solo";
    game.elapsed = 0;
    game.stormRadius = 690;
    game.kills = 0;
    game.firing = false;
    game.sprinting = false;
    game.moveX = 0;
    game.moveY = 0;
    keys.clear();
    game.bullets = [];
    game.loot = [];
    game.player = {
      name: "NovaPilot", x: world.centerX, y: world.centerY, hp: 100, shield: 75,
      alive: true, speed: 205, rank: 1, ammo: 30, reserve: 90, medkits: 2,
      cooldown: 0, reload: 0, isPlayer: true
    };
    game.bots = Array.from({ length: 99 }, (_, index) => makeBot(index));
    for (let i = 0; i < 120; i++) {
      const angle = random(0, Math.PI * 2);
      const radius = random(50, 640);
      makeLoot(world.centerX + Math.cos(angle) * radius, world.centerY + Math.sin(angle) * radius);
    }
    document.getElementById("arenaMode").textContent = `${game.mode} · Skybreak`;
    document.getElementById("arenaResult").hidden = true;
    document.getElementById("arenaToast").classList.remove("show");
    document.body.style.overflow = "hidden";
    game.active = true;
    overlay.hidden = false;
    resize();
    updateHud();
    game.lastTime = performance.now();
    game.frame = requestAnimationFrame(loop);
    setTimeout(() => canvas.focus(), 0);
  }

  function leave() {
    game.active = false;
    cancelAnimationFrame(game.frame);
    overlay.hidden = true;
    document.body.style.overflow = "";
    game.firing = false;
    keys.clear();
  }

  function say(message) {
    const node = document.getElementById("arenaToast");
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(game.toastTimer);
    game.toastTimer = setTimeout(() => node.classList.remove("show"), 1600);
  }

  function updateHud() {
    const player = game.player;
    if (!player) return;
    const weapon = weapons[player.rank - 1];
    document.getElementById("aliveCount").textContent = aliveBots().length + (player.alive ? 1 : 0);
    document.getElementById("killCount").textContent = game.kills;
    document.getElementById("healthText").textContent = Math.ceil(player.hp);
    document.getElementById("shieldText").textContent = Math.ceil(player.shield);
    document.getElementById("healthBar").style.width = `${player.hp}%`;
    document.getElementById("shieldBar").style.width = `${player.shield}%`;
    document.getElementById("weaponName").textContent = weapon.name;
    document.getElementById("ammoText").textContent =
      `${player.ammo} / ${player.reserve} · ${player.medkits} medkits`;
    const left = Math.max(0, Math.ceil(145 - game.elapsed));
    document.getElementById("arenaMode").textContent =
      game.elapsed < 18 ? `${game.mode} · storm closes in ${Math.max(0, Math.ceil(18 - game.elapsed))}s` :
        `${game.mode} · safe zone ${Math.floor(game.stormRadius)}m · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  }

  function healPlayer() {
    const player = game.player;
    if (!player.alive) return;
    if (!player.medkits) { say("No medkits left. Find supplies."); return; }
    if (player.hp >= 100) { say("Health is already full."); return; }
    player.medkits--;
    player.hp = Math.min(100, player.hp + 45);
    say("Medkit used · +45 health");
    updateHud();
  }

  function reload() {
    const player = game.player;
    if (player.reload > 0 || player.ammo === weapons[player.rank - 1].clip || player.reserve <= 0) return;
    player.reload = 1.05;
    say("Reloading…");
  }

  function pickLoot(entity, item) {
    if (item.kind === "medkit") {
      if (entity.isPlayer) entity.medkits = Math.min(5, entity.medkits + 1);
      else entity.hp = Math.min(100, entity.hp + 35);
    } else if (item.kind === "shield") {
      entity.shield = Math.min(100, entity.shield + 35);
    } else if (item.kind === "ammo") {
      if (entity.isPlayer) entity.reserve = Math.min(180, entity.reserve + 30);
    } else if (item.kind === "weapon" && item.rank > entity.rank) {
      entity.rank = item.rank;
      if (entity.isPlayer) {
        entity.ammo = weapons[entity.rank - 1].clip;
        entity.reserve += 30;
      }
    }
    game.loot.splice(game.loot.indexOf(item), 1);
    if (entity.isPlayer) {
      const labels = { medkit: "Medkit", shield: "Shield cells", ammo: "Rifle ammo", weapon: weapons[entity.rank - 1].name };
      say(`${labels[item.kind]} collected`);
      updateHud();
    }
  }

  function canUseLoot(entity, item) {
    if (item.kind === "medkit") return entity.isPlayer ? entity.medkits < 5 : entity.hp < 82;
    if (item.kind === "shield") return entity.shield < 70;
    if (item.kind === "ammo") return entity.isPlayer ? entity.reserve < 150 : false;
    return item.kind === "weapon" && item.rank > entity.rank;
  }

  function interactLoot() {
    const player = game.player;
    let nearest = null;
    let nearestDistance = 84;
    for (const item of game.loot) {
      const d = distance(player, item);
      if (d < nearestDistance) { nearest = item; nearestDistance = d; }
    }
    if (nearest) pickLoot(player, nearest);
    else say("No loot in reach.");
  }

  function damage(target, amount, owner) {
    if (!target.alive) return;
    const shieldHit = Math.min(target.shield, amount);
    target.shield -= shieldHit;
    target.hp = Math.max(0, target.hp - (amount - shieldHit));
    if (target.hp <= 0) {
      target.alive = false;
      if (owner === game.player) {
        game.kills++;
        makeLoot(target.x + random(-14, 14), target.y + random(-14, 14), "medkit");
        say(`Eliminated ${target.name}`);
      }
    }
    if (target.isPlayer) updateHud();
  }

  function shoot(shooter, targetX, targetY) {
    if (!shooter.alive) return;
    const weapon = weapons[shooter.rank - 1];
    if (shooter.isPlayer) {
      if (shooter.reload > 0) return;
      if (shooter.ammo <= 0) { reload(); return; }
      shooter.ammo--;
    }
    const dx = targetX - shooter.x;
    const dy = targetY - shooter.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    const spread = shooter.isPlayer ? 0 : random(-0.1, 0.1);
    const angle = Math.atan2(dy, dx) + spread;
    const speed = shooter.isPlayer ? 670 : 470;
    game.bullets.push({
      x: shooter.x + Math.cos(angle) * 15, y: shooter.y + Math.sin(angle) * 15,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      damage: shooter.isPlayer ? weapon.damage : random(6, 10),
      owner: shooter, life: shooter.isPlayer ? 1.1 : 1.35,
      color: shooter.isPlayer ? "#65eaff" : shooter.color
    });
    shooter.cooldown = shooter.isPlayer ? weapon.delay : random(0.78, 1.2);
    if (shooter.isPlayer) updateHud();
  }

  function useStorm(dt, entity) {
    if (distance(entity, world) > game.stormRadius) {
      damage(entity, (entity.isPlayer ? 10 : 14) * dt, null);
      if (entity.isPlayer && Math.floor(game.elapsed) % 4 === 0) say("Storm damage! Get inside the safe zone.");
    }
  }

  function moveEntity(entity, dx, dy, speed, dt) {
    const magnitude = Math.hypot(dx, dy);
    if (!magnitude) return;
    entity.x = clamp(entity.x + dx / magnitude * speed * dt, 28, world.width - 28);
    entity.y = clamp(entity.y + dy / magnitude * speed * dt, 28, world.height - 28);
  }

  function updatePlayer(dt) {
    const player = game.player;
    if (!player.alive) return;
    let x = game.moveX;
    let y = game.moveY;
    if (keys.has("w") || keys.has("arrowup")) y -= 1;
    if (keys.has("s") || keys.has("arrowdown")) y += 1;
    if (keys.has("a") || keys.has("arrowleft")) x -= 1;
    if (keys.has("d") || keys.has("arrowright")) x += 1;
    const speed = player.speed * ((keys.has("shift") || game.sprinting) ? 1.38 : 1);
    moveEntity(player, x, y, speed, dt);
    player.cooldown = Math.max(0, player.cooldown - dt);
    if (player.reload > 0) {
      player.reload -= dt;
      if (player.reload <= 0) {
        const clip = weapons[player.rank - 1].clip;
        const amount = Math.min(clip - player.ammo, player.reserve);
        player.ammo += amount;
        player.reserve -= amount;
        say("Reload complete");
        updateHud();
      }
    }
    if ((game.firing || keys.has(" ") || keys.has("enter")) && player.cooldown <= 0) {
      const aimX = player.x + game.pointerX;
      const aimY = player.y + game.pointerY;
      shoot(player, aimX, aimY);
    }
    for (const item of game.loot) {
      if (canUseLoot(player, item) && distance(player, item) < 31) {
        pickLoot(player, item);
        break;
      }
    }
    useStorm(dt, player);
  }

  function chooseBotLoot(bot) {
    let best = null;
    let bestDistance = 520;
    for (const item of game.loot) {
      if (!canUseLoot(bot, item)) continue;
      const d = distance(bot, item);
      if (d < bestDistance) { best = item; bestDistance = d; }
    }
    return best;
  }

  function updateBot(bot, dt) {
    if (!bot.alive) return;
    bot.cooldown = Math.max(0, bot.cooldown - dt);
    bot.wander -= dt;
    const opponents = [game.player, ...game.bots].filter(person => person.alive && person !== bot);
    let target = null;
    let targetDistance = 600;
    for (const person of opponents) {
      const d = distance(bot, person);
      if (d < targetDistance) { target = person; targetDistance = d; }
    }
    let dx = 0;
    let dy = 0;
    if (distance(bot, world) > game.stormRadius - 28) {
      dx = world.centerX - bot.x;
      dy = world.centerY - bot.y;
    } else if (target && targetDistance < 540) {
      const towardX = (target.x - bot.x) / Math.max(1, targetDistance);
      const towardY = (target.y - bot.y) / Math.max(1, targetDistance);
      if (targetDistance > 245) { dx = towardX; dy = towardY; }
      else if (targetDistance < 135) { dx = -towardX; dy = -towardY; }
      dx += -towardY * bot.strafe * 0.72;
      dy += towardX * bot.strafe * 0.72;
      if (targetDistance < (bot.rank === 1 ? 420 : 500) && bot.cooldown <= 0) {
        shoot(bot, target.x + random(-18, 18), target.y + random(-18, 18));
      }
    } else {
      const loot = chooseBotLoot(bot);
      if (loot && distance(bot, loot) < 520) {
        dx = loot.x - bot.x;
        dy = loot.y - bot.y;
      } else {
        if (!bot.goal || bot.wander <= 0 || distance(bot, bot.goal) < 35) {
          const angle = random(0, Math.PI * 2);
          const radius = random(120, Math.max(140, game.stormRadius - 75));
          bot.goal = { x: world.centerX + Math.cos(angle) * radius, y: world.centerY + Math.sin(angle) * radius };
          bot.wander = random(2.5, 5);
          bot.strafe *= -1;
        }
        dx = bot.goal.x - bot.x;
        dy = bot.goal.y - bot.y;
      }
    }
    moveEntity(bot, dx, dy, bot.speed, dt);
    for (const item of game.loot) {
      if (canUseLoot(bot, item) && distance(bot, item) < 27) {
        pickLoot(bot, item);
        break;
      }
    }
    useStorm(dt, bot);
  }

  function updateBullets(dt) {
    for (let i = game.bullets.length - 1; i >= 0; i--) {
      const bullet = game.bullets[i];
      bullet.x += bullet.vx * dt;
      bullet.y += bullet.vy * dt;
      bullet.life -= dt;
      let hit = null;
      const targets = bullet.owner === game.player ? game.bots : [game.player, ...game.bots];
      for (const person of targets) {
        if (person === bullet.owner || !person.alive) continue;
        if (Math.hypot(person.x - bullet.x, person.y - bullet.y) < 17) { hit = person; break; }
      }
      if (hit) {
        damage(hit, bullet.damage, bullet.owner);
        game.bullets.splice(i, 1);
      } else if (bullet.life <= 0 || bullet.x < 0 || bullet.y < 0 || bullet.x > world.width || bullet.y > world.height) {
        game.bullets.splice(i, 1);
      }
    }
  }

  function update(dt) {
    game.elapsed += dt;
    if (game.elapsed > game.stormWait && game.stormRadius > 190) game.stormRadius = Math.max(190, game.stormRadius - dt * 3.3);
    updatePlayer(dt);
    game.bots.forEach(bot => updateBot(bot, dt));
    updateBullets(dt);
    game.camera.x = clamp(game.player.x, game.width / 2, world.width - game.width / 2);
    game.camera.y = clamp(game.player.y, game.height / 2, world.height - game.height / 2);
    if (game.elapsed % 0.4 < dt) updateHud();
    if (!game.player.alive) finish(false);
    else if (!aliveBots().length) finish(true);
  }

  function screenPoint(entity) {
    return { x: entity.x - game.camera.x + game.width / 2, y: entity.y - game.camera.y + game.height / 2 };
  }

  function drawGround() {
    ctx.fillStyle = "#253949";
    ctx.fillRect(0, 0, game.width, game.height);
    const left = game.camera.x - game.width / 2;
    const top = game.camera.y - game.height / 2;
    const startX = Math.floor(left / 120) * 120;
    const startY = Math.floor(top / 120) * 120;
    for (let x = startX; x < left + game.width + 120; x += 120) {
      for (let y = startY; y < top + game.height + 120; y += 120) {
        if (x < 0 || y < 0 || x > world.width || y > world.height) continue;
        const hash = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
        ctx.fillStyle = hash > 0.82 ? "#41634f" : hash > 0.48 ? "#365846" : "#315142";
        const sx = x - left;
        const sy = y - top;
        ctx.fillRect(sx, sy, 120, 120);
        ctx.fillStyle = "#c5e59b20";
        ctx.beginPath();
        ctx.arc(sx + 25 + hash * 65, sy + 22 + hash * 75, 2 + hash * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = "#f5d99255";
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 12]);
    ctx.beginPath();
    ctx.moveTo(world.width * 0.2 - left, world.height * 0.78 - top);
    ctx.quadraticCurveTo(world.width * 0.5 - left, world.height * 0.45 - top, world.width * 0.85 - left, world.height * 0.32 - top);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const landmark of [{ x: 650, y: 460, label: "MOSSY RIDGE" }, { x: 1570, y: 970, label: "SUNFALL BAY" }]) {
      const p = screenPoint(landmark);
      ctx.fillStyle = "#192b32";
      ctx.beginPath(); ctx.arc(p.x, p.y, 47, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#3e7472";
      ctx.beginPath(); ctx.arc(p.x - 12, p.y - 9, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff99";
      ctx.font = "800 9px Arial";
      ctx.textAlign = "center";
      ctx.fillText(landmark.label, p.x, p.y + 63);
    }
  }

  function drawStorm() {
    const center = screenPoint(world);
    ctx.save();
    ctx.fillStyle = "#6654dc36";
    ctx.beginPath();
    ctx.rect(0, 0, game.width, game.height);
    ctx.arc(center.x, center.y, game.stormRadius, 0, Math.PI * 2, true);
    ctx.fill("evenodd");
    ctx.restore();
    ctx.strokeStyle = "#65d9ffdd";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(center.x, center.y, game.stormRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const outside = distance(game.player, world) > game.stormRadius;
    if (outside) {
      ctx.fillStyle = "#ff8065";
      ctx.font = "900 11px Arial";
      ctx.textAlign = "center";
      ctx.fillText("RETURN TO THE SAFE ZONE", game.width / 2, 45);
    }
  }

  function drawLoot(item) {
    const p = screenPoint(item);
    if (p.x < -25 || p.y < -25 || p.x > game.width + 25 || p.y > game.height + 25) return;
    item.pulse += 0.04;
    const color = item.kind === "medkit" ? "#ff8e72" : item.kind === "shield" ? "#64cfff" : item.kind === "ammo" ? "#ffd46a" : "#c49bff";
    ctx.fillStyle = `${color}33`;
    ctx.beginPath(); ctx.arc(p.x, p.y, 11 + Math.sin(item.pulse) * 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.font = "900 14px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.kind === "medkit" ? "+" : item.kind === "shield" ? "◇" : item.kind === "ammo" ? "▤" : "✦", p.x, p.y);
    ctx.textBaseline = "alphabetic";
  }

  function drawPerson(person, player) {
    if (!person.alive) return;
    const p = screenPoint(person);
    if (p.x < -40 || p.y < -40 || p.x > game.width + 40 || p.y > game.height + 40) return;
    const angle = player ? Math.atan2(game.pointerY, game.pointerX) : 0;
    if (person.shield > 0) {
      ctx.strokeStyle = player ? "#6ce8ff99" : `${person.color}77`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = player ? "#61e0ff" : person.color;
    ctx.shadowColor = player ? "#59d9ff" : person.color;
    ctx.shadowBlur = player ? 13 : 7;
    ctx.beginPath(); ctx.arc(p.x, p.y, player ? 11 : 9, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    if (player) {
      ctx.strokeStyle = "#f4ffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(angle) * 19, p.y + Math.sin(angle) * 19);
      ctx.stroke();
    }
    if (!player) {
      ctx.fillStyle = "#fff";
      ctx.font = "700 9px Arial";
      ctx.textAlign = "center";
      ctx.fillText(person.name, p.x, p.y - 19);
    }
    const barWidth = player ? 32 : 25;
    ctx.fillStyle = "#10121acc";
    ctx.fillRect(p.x - barWidth / 2, p.y + 14, barWidth, 3);
    ctx.fillStyle = "#6fea9a";
    ctx.fillRect(p.x - barWidth / 2, p.y + 14, barWidth * person.hp / 100, 3);
  }

  function draw() {
    drawGround();
    drawStorm();
    game.loot.forEach(drawLoot);
    for (const bullet of game.bullets) {
      const p = screenPoint(bullet);
      ctx.fillStyle = bullet.color;
      ctx.shadowColor = bullet.color;
      ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    game.bots.forEach(bot => drawPerson(bot, false));
    drawPerson(game.player, true);
    if (game.width > 640) {
      ctx.strokeStyle = "#ffffffbb";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(game.width / 2 + game.pointerX, game.height / 2 + game.pointerY, 8, 0, Math.PI * 2);
      ctx.moveTo(game.width / 2 + game.pointerX - 13, game.height / 2 + game.pointerY);
      ctx.lineTo(game.width / 2 + game.pointerX - 5, game.height / 2 + game.pointerY);
      ctx.moveTo(game.width / 2 + game.pointerX + 5, game.height / 2 + game.pointerY);
      ctx.lineTo(game.width / 2 + game.pointerX + 13, game.height / 2 + game.pointerY);
      ctx.stroke();
    }
  }

  function finish(won) {
    if (!game.active) return;
    game.active = false;
    cancelAnimationFrame(game.frame);
    document.getElementById("resultTitle").textContent = won ? "Victory Royale" : "Eliminated";
    const minutes = Math.floor(game.elapsed / 60);
    const seconds = String(Math.floor(game.elapsed % 60)).padStart(2, "0");
    document.getElementById("resultCopy").textContent =
      `${game.kills} eliminations · survived ${minutes}:${seconds}`;
    document.getElementById("arenaResult").hidden = false;
  }

  function loop(now) {
    if (!game.active) return;
    const dt = Math.min(0.05, Math.max(0, (now - game.lastTime) / 1000));
    game.lastTime = now;
    update(dt);
    draw();
    if (game.active) game.frame = requestAnimationFrame(loop);
  }

  function pointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    game.pointerX = event.clientX - rect.left - game.width / 2;
    game.pointerY = event.clientY - rect.top - game.height / 2;
  }

  canvas.addEventListener("pointermove", pointerPosition);
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    pointerPosition(event);
    game.firing = true;
    canvas.setPointerCapture(event.pointerId);
  });
  window.addEventListener("pointerup", () => { game.firing = false; });
  window.addEventListener("pointercancel", () => { game.firing = false; });
  window.addEventListener("resize", resize);
  window.addEventListener("keydown", event => {
    if (!game.active || event.target.matches("input,textarea,select")) return;
    const key = event.key.toLowerCase();
    if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) event.preventDefault();
    keys.add(key);
    if (event.repeat) return;
    if (key === "r") reload();
    if (key === "q") healPlayer();
    if (key === "e") interactLoot();
    if (key === "escape") leave();
  });
  window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => { game.firing = false; keys.clear(); });

  const stick = document.getElementById("moveStick");
  const knob = stick.querySelector(".stick-knob");
  function moveStick(event) {
    const rect = stick.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const radius = rect.width * 0.34;
    const length = Math.min(radius, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);
    game.moveX = Math.cos(angle) * length / radius;
    game.moveY = Math.sin(angle) * length / radius;
    knob.style.transform = `translate(${Math.cos(angle) * length}px,${Math.sin(angle) * length}px)`;
  }
  stick.addEventListener("pointerdown", event => {
    event.preventDefault();
    stick.setPointerCapture(event.pointerId);
    moveStick(event);
  });
  stick.addEventListener("pointermove", event => { if (stick.hasPointerCapture(event.pointerId)) moveStick(event); });
  function releaseStick() { game.moveX = 0; game.moveY = 0; knob.style.transform = ""; }
  stick.addEventListener("pointerup", releaseStick);
  stick.addEventListener("pointercancel", releaseStick);

  document.querySelectorAll("[data-touch]").forEach(button => {
    const action = button.dataset.touch;
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      if (action === "fire") game.firing = true;
      if (action === "reload") reload();
      if (action === "heal") healPlayer();
      if (action === "loot") interactLoot();
      if (action === "move") game.sprinting = true;
    });
    const release = () => {
      if (action === "fire") game.firing = false;
      if (action === "move") game.sprinting = false;
    };
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("pointerleave", release);
  });

  document.getElementById("quitArena").addEventListener("click", leave);
  document.getElementById("resultQuit").addEventListener("click", leave);
  document.getElementById("rematch").addEventListener("click", () => newMatch(game.mode));
  window.RiftboundArena = { start: newMatch };
})();
