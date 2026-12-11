(() => {
  const canvas = document.getElementById("rideCanvas");
  const ctx = canvas.getContext("2d");
  const bikeCanvas = document.getElementById("bike3dCanvas");
  const gl = bikeCanvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false });
  const panel = document.querySelector(".ride-panel");
  const bikes = [
    { name: "Volt Sprint", tag: "NIMBLE / 68 MPH", top: 68, accel: 84, color: "#7650d7", frame: "#7650d7" },
    { name: "Coast Runner", tag: "BALANCED / 76 MPH", top: 76, accel: 73, color: "#41bdb0", frame: "#41bdb0" },
    { name: "Night Current", tag: "POWER / 88 MPH", top: 88, accel: 67, color: "#8069cf", frame: "#8069cf" }
  ];
  const paints = ["#7650d7", "#ff784f", "#41bdb0", "#f2c65d", "#263636", "#f3eee1"];
  const state = {
    running: false, last: 0, time: 0, width: 1, height: 1, dpr: 1,
    speed: 0, maxSpeed: 76, x: 0, steer: 0, throttle: false, braking: false,
    wheelie: true, camera: "third", scene: "stunt", progress: 0, score: 0, battery: 100,
    trickTime: 0, trickDone: false, trickRotation: 0, trickLift: 0,
    paint: paints[0], bikeIndex: 0, keys: new Set(), touchSteer: 0, sound: true,
    audio: null, toastTimer: 0, boost: false, tokenDistance: 210, sway: 0
  };
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const hash = n => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  let bikeProgram = null;
  let bikeBuffer = null;
  let bikeVertexCount = 0;
  let bikeModelDirty = true;
  let bikeVertices = [];
  let mvpLocation;
  let modelLocation;
  let positionLocation;
  let normalLocation;
  let colorLocation;

  function createBikeRenderer() {
    if (!gl) return false;
    const vertexSource = `
      attribute vec3 aPosition;
      attribute vec3 aNormal;
      attribute vec4 aColor;
      uniform mat4 uMvp;
      uniform mat4 uModel;
      varying vec3 vNormal;
      varying vec4 vColor;
      void main() {
        gl_Position = uMvp * vec4(aPosition, 1.0);
        vNormal = mat3(uModel) * aNormal;
        vColor = aColor;
      }`;
    const fragmentSource = `
      precision mediump float;
      varying vec3 vNormal;
      varying vec4 vColor;
      void main() {
        vec3 light = normalize(vec3(-0.45, 0.85, 0.8));
        float shade = 0.43 + max(dot(normalize(vNormal), light), 0.0) * 0.62;
        gl_FragColor = vec4(vColor.rgb * shade, vColor.a);
      }`;
    const shader = (type, source) => {
      const item = gl.createShader(type);
      gl.shaderSource(item, source);
      gl.compileShader(item);
      if (!gl.getShaderParameter(item, gl.COMPILE_STATUS)) {
        console.error("Bike renderer shader failed:", gl.getShaderInfoLog(item));
        return null;
      }
      return item;
    };
    const vertex = shader(gl.VERTEX_SHADER, vertexSource);
    const fragment = shader(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) return false;
    bikeProgram = gl.createProgram();
    gl.attachShader(bikeProgram, vertex);
    gl.attachShader(bikeProgram, fragment);
    gl.linkProgram(bikeProgram);
    if (!gl.getProgramParameter(bikeProgram, gl.LINK_STATUS)) {
      console.error("Bike renderer program failed:", gl.getProgramInfoLog(bikeProgram));
      return false;
    }
    bikeBuffer = gl.createBuffer();
    mvpLocation = gl.getUniformLocation(bikeProgram, "uMvp");
    modelLocation = gl.getUniformLocation(bikeProgram, "uModel");
    positionLocation = gl.getAttribLocation(bikeProgram, "aPosition");
    normalLocation = gl.getAttribLocation(bikeProgram, "aNormal");
    colorLocation = gl.getAttribLocation(bikeProgram, "aColor");
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);
    return true;
  }

  function rgb(hex) {
    const value = Number.parseInt(hex.slice(1), 16);
    return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255, 1];
  }

  function addTriangle(a, b, c, color) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    const normal = [nx / length, ny / length, nz / length];
    const tint = rgb(color);
    for (const point of [a, b, c]) bikeVertices.push(...point, ...normal, ...tint);
  }

  function addQuad(a, b, c, d, color) {
    addTriangle(a, b, c, color);
    addTriangle(a, c, d, color);
  }

  function addBox(center, size, color) {
    const [x, y, z] = center;
    const [w, h, d] = size;
    const x0 = x - w / 2, x1 = x + w / 2;
    const y0 = y - h / 2, y1 = y + h / 2;
    const z0 = z - d / 2, z1 = z + d / 2;
    addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
    addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
  }

  function addSphere(center, radii, color, slices = 12, bands = 8) {
    for (let lat = 0; lat < bands; lat++) {
      const a1 = -Math.PI / 2 + lat / bands * Math.PI;
      const a2 = -Math.PI / 2 + (lat + 1) / bands * Math.PI;
      for (let lon = 0; lon < slices; lon++) {
        const b1 = lon / slices * Math.PI * 2;
        const b2 = (lon + 1) / slices * Math.PI * 2;
        const point = (a, b) => [center[0] + Math.cos(a) * Math.cos(b) * radii[0],
          center[1] + Math.sin(a) * radii[1], center[2] + Math.cos(a) * Math.sin(b) * radii[2]];
        const p1 = point(a1, b1), p2 = point(a1, b2), p3 = point(a2, b2), p4 = point(a2, b1);
        addQuad(p1, p2, p3, p4, color);
      }
    }
  }

  function addCylinder(start, end, radius, color, sides = 8) {
    const axis = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
    const magnitude = Math.hypot(...axis) || 1;
    const direction = axis.map(value => value / magnitude);
    const reference = Math.abs(direction[1]) > .9 ? [1, 0, 0] : [0, 1, 0];
    let u = [direction[1] * reference[2] - direction[2] * reference[1],
      direction[2] * reference[0] - direction[0] * reference[2],
      direction[0] * reference[1] - direction[1] * reference[0]];
    const uLength = Math.hypot(...u) || 1;
    u = u.map(value => value / uLength);
    const v = [direction[1] * u[2] - direction[2] * u[1],
      direction[2] * u[0] - direction[0] * u[2],
      direction[0] * u[1] - direction[1] * u[0]];
    const ringPoint = (origin, angle) => [
      origin[0] + radius * (u[0] * Math.cos(angle) + v[0] * Math.sin(angle)),
      origin[1] + radius * (u[1] * Math.cos(angle) + v[1] * Math.sin(angle)),
      origin[2] + radius * (u[2] * Math.cos(angle) + v[2] * Math.sin(angle))
    ];
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2;
      addQuad(ringPoint(start, a), ringPoint(start, b), ringPoint(end, b), ringPoint(end, a), color);
      addTriangle(start, ringPoint(start, b), ringPoint(start, a), color);
      addTriangle(end, ringPoint(end, a), ringPoint(end, b), color);
    }
  }

  function addWheel(center, frameColor) {
    const [x, y, z] = center;
    const tire = "#202a29";
    for (let i = 0; i < 30; i++) {
      const a1 = i / 30 * Math.PI * 2, a2 = (i + 1) / 30 * Math.PI * 2;
      for (let j = 0; j < 8; j++) {
        const b1 = j / 8 * Math.PI * 2, b2 = (j + 1) / 8 * Math.PI * 2;
        const point = (a, b) => [x + (.36 + .075 * Math.cos(b)) * Math.cos(a),
          y + (.36 + .075 * Math.cos(b)) * Math.sin(a), z + .075 * Math.sin(b)];
        addQuad(point(a1, b1), point(a2, b1), point(a2, b2), point(a1, b2), tire);
      }
    }
    for (const side of [-.055, .055]) {
      const rimZ = z + side;
      for (let i = 0; i < 22; i++) {
        const a1 = i / 22 * Math.PI * 2, a2 = (i + 1) / 22 * Math.PI * 2;
        const p1 = [x + .29 * Math.cos(a1), y + .29 * Math.sin(a1), rimZ];
        const p2 = [x + .29 * Math.cos(a2), y + .29 * Math.sin(a2), rimZ];
        const c = [x, y, rimZ];
        addCylinder(c, p1, .008, "#d5d8c8", 5);
        addCylinder(c, p2, .008, "#d5d8c8", 5);
        addCylinder(p1, p2, .012, frameColor, 5);
      }
      addCylinder([x, y, z - .12], [x, y, z + .12], .055, "#e0e0d2", 10);
    }
  }

  function buildBikeModel() {
    bikeVertices = [];
    const paint = state.paint;
    const dark = "#273331";
    const metal = "#b9c9b9";
    const skin = "#d5a17f";
    const rear = [0, .39, 0], front = [2.03, .39, 0];
    addWheel(rear, paint);
    addWheel(front, paint);
    const frame = [
      [0, .39, 0, .5, .47, 0], [.5, .47, 0, .91, 1.02, 0],
      [.91, 1.02, 0, 1.53, .78, 0], [1.53, .78, 0, 2.03, .39, 0],
      [.5, .47, 0, 1.53, .78, 0], [.91, 1.02, 0, .58, 1.07, 0],
      [.58, 1.07, 0, .34, .98, 0], [.34, .98, 0, .25, 1.0, 0],
      [1.53, .78, 0, 1.67, 1.11, 0], [1.67, 1.11, 0, 2.03, .39, 0]
    ];
    frame.forEach(([ax, ay, az, bx, by, bz], index) =>
      addCylinder([ax, ay, az], [bx, by, bz], index < 4 ? .047 : .035, index < 4 ? paint : metal));
    addBox([.99, .75, 0], [.53, .59, .38], paint);
    addBox([1.01, .77, .2], [.22, .29, .025], "#c8b9ef");
    addSphere([.96, .65, 0], [.25, .22, .21], "#303b38");
    addSphere([1.03, .71, .02], [.16, .15, .16], "#d9d4c2");
    addSphere([.73, 1.09, 0], [.31, .12, .23], dark);
    addSphere([1.03, 1.0, 0], [.36, .2, .25], paint);
    addCylinder([.63, 1.2, 0], [1.3, 1.14, 0], .052, dark);
    addSphere([1.83, 1.08, 0], [.16, .13, .17], "#fff3c8");
    addCylinder([1.72, 1.28, 0], [2.17, 1.23, 0], .035, dark);
    addCylinder([1.72, 1.28, 0], [1.61, 1.31, .22], .034, dark);
    addCylinder([1.72, 1.28, 0], [1.61, 1.31, -.22], .034, dark);

    addBox([.64, 1.52, 0], [.43, .48, .43], "#f0eee6");
    addBox([.68, 1.92, 0], [.37, .37, .35], skin);
    addBox([.69, 2.12, 0], [.41, .12, .39], "#29292f");
    addBox([.43, 1.29, .14], [.25, .42, .24], "#67686a");
    addBox([.43, 1.29, -.14], [.25, .42, .24], "#67686a");
    addBox([.44, .99, .14], [.31, .12, .24], "#f5f4ed");
    addBox([.44, .99, -.14], [.31, .12, .24], "#f5f4ed");
    addCylinder([.53, 1.62, .21], [.96, 1.35, .16], .075, "#f0eee6");
    addCylinder([.96, 1.35, .16], [1.61, 1.28, .13], .052, skin);
    addCylinder([.53, 1.62, -.21], [.96, 1.35, -.16], .075, "#f0eee6");
    addCylinder([.96, 1.35, -.16], [1.61, 1.28, -.13], .052, skin);

    const data = new Float32Array(bikeVertices);
    bikeVertexCount = data.length / 10;
    gl.bindBuffer(gl.ARRAY_BUFFER, bikeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    bikeModelDirty = false;
  }

  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    const range = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (near + far) * range, -1,
      0, 0, near * far * 2 * range, 0
    ]);
  }

  function lookAt(eye, target, up) {
    let z = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
    let length = Math.hypot(...z); z = z.map(v => v / length);
    let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
    length = Math.hypot(...x); x = x.map(v => v / length);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return new Float32Array([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]),
      -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]),
      -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1
    ]);
  }

  function multiply(a, b) {
    const out = new Float32Array(16);
    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < 4; row++) {
        out[column * 4 + row] = a[row] * b[column * 4] +
          a[4 + row] * b[column * 4 + 1] + a[8 + row] * b[column * 4 + 2] +
          a[12 + row] * b[column * 4 + 3];
      }
    }
    return out;
  }

  function drawBike3d() {
    if (!gl || !bikeProgram) return;
    if (bikeModelDirty) buildBikeModel();
    const width = Math.round(state.width * state.dpr);
    const height = Math.round(state.height * state.dpr);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (state.camera === "first") return;
    gl.useProgram(bikeProgram);
    const fov = 39 * Math.PI / 180;
    const projection = perspective(fov, width / height, .1, 60);
    const view = lookAt([2.35, 3.75, 8.3], [0, 2.35, 0], [0, 1, 0]);
    const angle = state.trickTime > 0 ? state.trickRotation : state.wheelie && (state.speed > 5 || !state.running)
      ? .25 + .20 * state.speed / state.maxSpeed : 0;
    const c = Math.cos(angle), s = Math.sin(angle);
    const rootX = -1.03 + state.x * 1.15;
    const rootY = .04 + (state.trickTime > 0 ? state.trickLift / 90 : 0);
    const model = new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, rootX, rootY, 0, 1]);
    const mvp = multiply(projection, multiply(view, model));
    gl.uniformMatrix4fv(mvpLocation, false, mvp);
    gl.uniformMatrix4fv(modelLocation, false, model);
    gl.bindBuffer(gl.ARRAY_BUFFER, bikeBuffer);
    const stride = 10 * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(normalLocation);
    gl.vertexAttribPointer(normalLocation, 3, gl.FLOAT, false, stride, 3 * Float32Array.BYTES_PER_ELEMENT);
    gl.enableVertexAttribArray(colorLocation);
    gl.vertexAttribPointer(colorLocation, 4, gl.FLOAT, false, stride, 6 * Float32Array.BYTES_PER_ELEMENT);
    gl.drawArrays(gl.TRIANGLES, 0, bikeVertexCount);
  }

  function resize() {
    const rect = panel.getBoundingClientRect();
    state.width = Math.max(1, rect.width);
    state.height = Math.max(1, rect.height);
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(state.width * state.dpr);
    canvas.height = Math.round(state.height * state.dpr);
    bikeCanvas.width = Math.round(state.width * state.dpr);
    bikeCanvas.height = Math.round(state.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    render();
  }

  function svgBike(color) {
    return `<svg viewBox="0 0 90 60" aria-hidden="true"><circle cx="19" cy="43" r="11" fill="none" stroke="#263636" stroke-width="4"/><circle cx="70" cy="43" r="11" fill="none" stroke="#263636" stroke-width="4"/><path d="M19 43 34 27 48 43H19l14-16 9-2 8 6 19 12M40 23l-5-7m0 0h-8m28 12 4-9 10 1" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 21q10-9 20 0l-4 8H34z" fill="${color}"/><path d="m31 29 13-1 6 7-5 5H31z" fill="#263636"/><circle cx="19" cy="43" r="3" fill="#e7eee1"/><circle cx="70" cy="43" r="3" fill="#e7eee1"/></svg>`;
  }

  function buildGarage() {
    const list = document.getElementById("bikeList");
    list.innerHTML = "";
    bikes.forEach((bike, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `bike-choice${index === state.bikeIndex ? " selected" : ""}`;
      button.setAttribute("aria-pressed", String(index === state.bikeIndex));
      button.innerHTML = `<span class="bike-thumb">${svgBike(bike.frame)}</span><span><strong>${bike.name}</strong><small>${bike.tag}</small></span><span class="check">${index === state.bikeIndex ? "✓" : ""}</span>`;
      button.addEventListener("click", () => selectBike(index));
      list.append(button);
    });
    const row = document.getElementById("paintRow");
    row.innerHTML = "";
    paints.forEach(color => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `swatch${state.paint === color ? " active" : ""}`;
      button.style.background = color;
      button.setAttribute("aria-label", `Paint bike ${color}`);
      button.setAttribute("aria-pressed", String(state.paint === color));
      button.addEventListener("click", () => {
        state.paint = color;
        buildGarage();
      });
      row.append(button);
    });
    const bike = bikes[state.bikeIndex];
    bikeModelDirty = true;
    document.getElementById("topSpeed").textContent = `${bike.top} MPH`;
    document.getElementById("speedStat").style.width = `${bike.top / 100 * 100}%`;
    document.getElementById("accelStatText").textContent = bike.accel > 78 ? "QUICK" : bike.accel > 70 ? "SMOOTH" : "TORQUE";
    document.getElementById("accelStat").style.width = `${bike.accel}%`;
    document.getElementById("bikeBuild").textContent = bike.name.toUpperCase();
    state.maxSpeed = bike.top;
  }

  function selectBike(index) {
    state.bikeIndex = index;
    state.paint = bikes[index].color;
    buildGarage();
    showToast(`${bikes[index].name} ready to ride`);
    render();
  }

  function rounded(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function drawSky() {
    const w = state.width;
    const h = state.height;
    const horizon = h * 0.43;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#75b5c3");
    sky.addColorStop(.58, "#f5b88a");
    sky.addColorStop(1, "#f8dcad");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon + 1);
    const sunX = w * .78;
    const sunY = h * .19;
    const sun = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, h * .15);
    sun.addColorStop(0, "#fff5c3");
    sun.addColorStop(.17, "#ffebb2");
    sun.addColorStop(1, "#ffdc9b00");
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, h * .15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff2c9";
    ctx.beginPath();
    ctx.arc(sunX, sunY, Math.max(13, h * .037), 0, Math.PI * 2);
    ctx.fill();
    drawCloud(w * .2 - ((state.progress * .01) % (w + 130)), h * .18, .8);
    drawCloud(w * .52 - ((state.progress * .006) % (w + 160)), h * .27, .6);
  }

  function drawCloud(x, y, scale) {
    const w = state.width;
    x = ((x % (w + 180)) + w + 180) % (w + 180) - 70;
    ctx.fillStyle = "#fff6e3aa";
    ctx.beginPath();
    ctx.ellipse(x, y, 34 * scale, 9 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(x - 15 * scale, y + 1, 15 * scale, 8 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 13 * scale, y - 5 * scale, 17 * scale, 12 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSkyline() {
    const w = state.width;
    const h = state.height;
    const horizon = h * .43;
    ctx.fillStyle = "#667b70";
    for (let i = 0; i < 21; i++) {
      const segment = w / 19;
      let x = i * segment - ((state.progress * .022) % segment);
      if (x < -segment) x += w + segment;
      const r = hash(i + 9);
      const bw = segment * (.46 + hash(i + 28) * .32);
      const bh = 17 + r * h * .14;
      ctx.fillStyle = ["#788a79", "#6f8279", "#8b8b79", "#71878a"][Math.floor(hash(i + 77) * 4)];
      ctx.fillRect(x, horizon - bh, bw, bh + 2);
      if (r > .72) {
        ctx.fillStyle = "#f4d99e";
        ctx.fillRect(x + bw * .32, horizon - bh - 7, bw * .36, 7);
      }
      ctx.fillStyle = "#f6dfb366";
      const rows = Math.floor(bh / 10);
      for (let j = 0; j < rows; j++) {
        ctx.fillRect(x + 4, horizon - bh + 6 + j * 9, 2, 3);
        if (bw > 22) ctx.fillRect(x + bw - 8, horizon - bh + 6 + j * 9, 2, 3);
      }
    }
    ctx.fillStyle = "#e9c28d";
    ctx.fillRect(0, horizon, w, h - horizon);
    ctx.fillStyle = "#8bc5c0";
    ctx.beginPath();
    ctx.moveTo(0, horizon + 7);
    ctx.quadraticCurveTo(w * .17, horizon - 3, w * .29, horizon + 8);
    ctx.lineTo(w * .29, h * .65);
    ctx.lineTo(0, h * .65);
    ctx.fill();
  }

  function curveAt(depth) {
    const curve = Math.sin((state.progress + depth * 680) * .00037) * .48 +
      Math.sin((state.progress + depth * 1300) * .00017) * .21;
    return curve * (1 - depth) * state.width * .28 + (state.steer * (1 - depth) * state.width * .08);
  }

  function roadMetrics(y) {
    const horizon = state.height * .43;
    const depth = clamp((y - horizon) / (state.height - horizon), 0, 1);
    const roadWidth = mix(state.width * .18, state.width * 1.14, depth);
    const center = state.width / 2 + curveAt(depth);
    return { depth, roadWidth, center };
  }

  function drawRoad() {
    const w = state.width;
    const h = state.height;
    const horizon = h * .43;
    ctx.fillStyle = "#d9b786";
    ctx.fillRect(0, horizon, w, h - horizon);
    const top = roadMetrics(horizon);
    const bottom = roadMetrics(h);
    ctx.fillStyle = "#454846";
    ctx.beginPath();
    ctx.moveTo(top.center - top.roadWidth / 2, horizon);
    ctx.lineTo(top.center + top.roadWidth / 2, horizon);
    ctx.lineTo(bottom.center + bottom.roadWidth / 2, h);
    ctx.lineTo(bottom.center - bottom.roadWidth / 2, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#d0b77f";
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(top.center + sign * (top.roadWidth / 2 - 2), horizon);
      ctx.lineTo(top.center + sign * (top.roadWidth / 2 + 3), horizon);
      ctx.lineTo(bottom.center + sign * (bottom.roadWidth / 2 + 14), h);
      ctx.lineTo(bottom.center + sign * (bottom.roadWidth / 2 - 8), h);
      ctx.closePath(); ctx.fill();
    }
    const phase = (state.progress * .0012) % .14;
    for (let i = -1; i < 15; i++) {
      const d = (i * .105 + phase) % 1;
      if (d < 0) continue;
      const y = horizon + Math.pow(d, 1.32) * (h - horizon);
      if (y < horizon || y > h) continue;
      const m = roadMetrics(y);
      const dashWidth = 2 + d * 5;
      const dashHeight = 3 + d * 17;
      ctx.fillStyle = "#f4ead2";
      for (const lane of [-1, 1]) {
        ctx.fillRect(m.center + lane * m.roadWidth * .17 - dashWidth / 2, y, dashWidth, dashHeight);
      }
    }
    ctx.fillStyle = "#f3ead4";
    ctx.fillRect(w * .5 - 2, h * .48, 4, h * .05);
  }

  function drawStuntYard() {
    const w = state.width;
    const h = state.height;
    const floorTop = h * .69;
    const wall = ctx.createLinearGradient(0, 0, 0, floorTop);
    wall.addColorStop(0, "#888785");
    wall.addColorStop(1, "#77797b");
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, floorTop);
    ctx.strokeStyle = "#b9b8b044";
    ctx.lineWidth = 1;
    const panelWidth = Math.max(70, w * .16);
    for (let x = 0; x < w; x += panelWidth) {
      ctx.strokeRect(x, h * .08, panelWidth, floorTop * .57);
      ctx.beginPath();
      ctx.moveTo(x, floorTop * .4);
      ctx.lineTo(x + panelWidth, floorTop * .4);
      ctx.stroke();
    }
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `900 ${Math.min(w * .2, h * .34)}px Arial Black, Arial, sans-serif`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#4a307788";
    ctx.fillStyle = "#a887e9cc";
    ctx.shadowColor = "#b498ee66";
    ctx.shadowBlur = 13;
    ctx.strokeText("VOLT", w * .5, h * .39, w * .83);
    ctx.fillText("VOLT", w * .5, h * .39, w * .83);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = "#eadf9a";
    ctx.lineWidth = 3;
    ctx.shadowColor = "#f4e39c";
    ctx.shadowBlur = 5;
    ctx.beginPath();
    const waveX = w * .68;
    const waveY = h * .22;
    ctx.moveTo(waveX, waveY + 22);
    for (let i = 0; i <= 8; i++) {
      const x = waveX + i * w * .035;
      const y = waveY + (i % 2 ? -19 : 17);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    const concrete = ctx.createLinearGradient(0, floorTop, 0, h);
    concrete.addColorStop(0, "#98999a");
    concrete.addColorStop(1, "#696c70");
    ctx.fillStyle = concrete;
    ctx.fillRect(0, floorTop, w, h - floorTop);
    ctx.fillStyle = "#d4d0c555";
    ctx.fillRect(0, floorTop + 8, w, 3);
    ctx.fillStyle = "#ece9df";
    ctx.fillRect(0, h * .91, w, 4);
    ctx.fillStyle = "#4c4e51";
    for (let i = 0; i < 12; i++) {
      const x = hash(i + 390) * w;
      const y = floorTop + hash(i + 920) * (h - floorTop);
      ctx.fillRect(x, y, 2 + hash(i + 222) * 5, 1);
    }
  }

  function drawPalm(x, ground, scale, side, index) {
    const height = scale * (.19 + hash(index + 50) * .05);
    const lean = (hash(index + 60) - .5) * 19;
    ctx.strokeStyle = "#765e48";
    ctx.lineWidth = Math.max(1.3, scale * 5);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, ground);
    ctx.quadraticCurveTo(x + lean * .4, ground - height * .54, x + lean, ground - height);
    ctx.stroke();
    const topX = x + lean;
    const topY = ground - height;
    ctx.strokeStyle = "#355d4d";
    ctx.lineWidth = Math.max(1, scale * 3);
    for (let i = 0; i < 7; i++) {
      const angle = -Math.PI * .88 + i * Math.PI * .26;
      const reach = height * (.32 + hash(index + i) * .1);
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo(topX + Math.cos(angle) * reach * .52, topY + Math.sin(angle) * reach * .32 + scale * 5,
        topX + Math.cos(angle) * reach, topY + Math.sin(angle) * reach);
      ctx.stroke();
    }
    if (side > 0 && scale > 35 && index % 4 === 1) {
      ctx.fillStyle = "#fff4d8";
      ctx.font = `900 ${Math.max(7, scale * .1)}px Arial`;
      ctx.fillText("SUNSHORE", x - scale * .44, ground - height * .18);
    }
  }

  function drawScenery() {
    const horizon = state.height * .43;
    const spacing = 145;
    const base = Math.floor(state.progress / spacing);
    for (let index = base - 2; index < base + 17; index++) {
      const worldZ = index * spacing;
      const distance = ((worldZ - state.progress) % 2600 + 2600) % 2600;
      const depth = clamp(1 - distance / 2600, 0, 1);
      const y = horizon + depth * depth * (state.height - horizon + 40);
      if (y < horizon || y > state.height + 35) continue;
      const road = roadMetrics(y);
      const sideDistance = road.roadWidth * (.56 + .09 * depth);
      const size = 10 + depth * 75;
      const randomSide = hash(index * 3.2);
      for (const side of [-1, 1]) {
        const x = road.center + side * (sideDistance + randomSide * state.width * .1 + size * .2);
        if (x < -size * 2 || x > state.width + size * 2) continue;
        if (hash(index + side * 57) > .3) drawPalm(x, y, size, side, index);
        else {
          ctx.fillStyle = "#f1d3a6";
          ctx.fillRect(x - size * .35, y - size * .42, size * .72, size * .42);
          ctx.fillStyle = "#c87759";
          ctx.beginPath();
          ctx.moveTo(x - size * .43, y - size * .42);
          ctx.lineTo(x, y - size * .66);
          ctx.lineTo(x + size * .44, y - size * .42);
          ctx.fill();
          ctx.fillStyle = "#8d6851";
          ctx.fillRect(x - size * .22, y - size * .25, size * .1, size * .12);
          ctx.fillRect(x + size * .12, y - size * .25, size * .1, size * .12);
        }
      }
    }
  }

  function drawCollectibles() {
    const positions = [state.tokenDistance, state.tokenDistance + 150, state.tokenDistance + 300];
    positions.forEach((distance, index) => {
      const remaining = distance - state.progress;
      if (remaining < 0 || remaining > 650) return;
      const depth = 1 - remaining / 650;
      const y = state.height * .43 + depth * depth * state.height * .57;
      const road = roadMetrics(y);
      const x = road.center + Math.sin(distance * .03) * road.roadWidth * .2;
      const radius = 3 + depth * 13;
      ctx.fillStyle = "#fff2b7";
      ctx.shadowColor = "#fff1a1";
      ctx.shadowBlur = 8 + depth * 15;
      ctx.beginPath();
      ctx.arc(x, y - radius * 2, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    });
    if (state.progress > state.tokenDistance) {
      state.tokenDistance += 450;
      state.score += 250;
      document.getElementById("scoreReadout").textContent = state.score.toLocaleString();
      showToast("+250 COAST CREDITS");
    }
  }

  function drawWheel(x, y, radius) {
    ctx.fillStyle = "#202d2c";
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#c8cec0";
    ctx.lineWidth = Math.max(1.2, radius * .14);
    ctx.beginPath(); ctx.arc(x, y, radius * .73, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#d0d5c6";
    ctx.beginPath(); ctx.arc(x, y, radius * .18, 0, Math.PI * 2); ctx.fill();
  }

  function drawBike() {
    const w = state.width, h = state.height;
    const firstPerson = state.camera === "first";
    if (!firstPerson && gl && bikeProgram) return;
    const jump = state.trickTime > 0 ? Math.sin(Math.PI * (1 - state.trickTime / .9)) * 52 : 0;
    state.trickLift = jump;
    const x = w / 2 + state.x * Math.min(115, w * .19);
    const y = h * .84 - jump;
    const scale = clamp(w / 550, .68, 1.25);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(state.trickTime > 0 ? state.trickRotation : state.steer * .07);
    if (state.wheelie && state.speed > 5 && !firstPerson) {
      ctx.translate(0, 4 * scale);
      ctx.rotate(-.16);
    }
    if (firstPerson) {
      ctx.fillStyle = "#273b38";
      ctx.lineCap = "round";
      ctx.lineWidth = 8 * scale;
      ctx.beginPath();
      ctx.moveTo(-44 * scale, 36 * scale);
      ctx.lineTo(-64 * scale, -9 * scale);
      ctx.lineTo(-88 * scale, -15 * scale);
      ctx.moveTo(44 * scale, 36 * scale);
      ctx.lineTo(64 * scale, -9 * scale);
      ctx.lineTo(88 * scale, -15 * scale);
      ctx.stroke();
      ctx.fillStyle = state.paint;
      ctx.beginPath();
      ctx.roundRect(-20 * scale, 7 * scale, 40 * scale, 34 * scale, 9 * scale);
      ctx.fill();
      ctx.fillStyle = "#fff4d9";
      ctx.fillRect(-6 * scale, -4 * scale, 12 * scale, 7 * scale);
      ctx.restore();
      return;
    }
    const bikeScale = scale * 1.15;
    const liftWheel = state.wheelie && (state.speed > 5 || !state.running)
      ? -Math.min(39, 19 + state.speed * .34) * bikeScale : 0;
    const rearX = -44 * bikeScale, frontX = 44 * bikeScale;
    const wheelY = 31 * bikeScale;
    const radius = 18 * bikeScale;
    ctx.fillStyle = "#17201e77";
    ctx.beginPath(); ctx.ellipse(0, wheelY + 18 * scale + jump, 72 * scale, 12 * scale, 0, 0, Math.PI * 2); ctx.fill();
    drawWheel(rearX, wheelY, radius);
    drawWheel(frontX, wheelY + liftWheel, radius);
    ctx.strokeStyle = state.paint;
    ctx.lineWidth = 6 * bikeScale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(rearX, wheelY);
    ctx.lineTo(-15 * bikeScale, -3 * bikeScale);
    ctx.lineTo(frontX, wheelY + liftWheel);
    ctx.lineTo(13 * bikeScale, 7 * bikeScale);
    ctx.lineTo(rearX, wheelY);
    ctx.moveTo(-15 * bikeScale, -3 * bikeScale);
    ctx.lineTo(13 * bikeScale, 7 * bikeScale);
    ctx.lineTo(5 * bikeScale, -17 * bikeScale);
    ctx.lineTo(-10 * bikeScale, -20 * bikeScale);
    ctx.stroke();
    ctx.fillStyle = "#273332";
    ctx.beginPath(); ctx.roundRect(-18 * bikeScale, -27 * bikeScale, 33 * bikeScale, 12 * bikeScale, 5 * bikeScale); ctx.fill();
    ctx.fillStyle = state.paint;
    ctx.beginPath();
    ctx.moveTo(-11 * bikeScale, -20 * bikeScale);
    ctx.lineTo(7 * bikeScale, -30 * bikeScale);
    ctx.lineTo(22 * bikeScale, -16 * bikeScale);
    ctx.lineTo(11 * bikeScale, 1 * bikeScale);
    ctx.lineTo(-11 * bikeScale, -2 * bikeScale);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#e7f7e7";
    ctx.beginPath(); ctx.ellipse(27 * bikeScale, -32 * bikeScale, 9 * bikeScale, 4 * bikeScale, -.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#273332";
    ctx.beginPath(); ctx.ellipse(6 * bikeScale, -35 * bikeScale, 15 * bikeScale, 5 * bikeScale, -.07, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#262b29";
    ctx.lineWidth = 8 * bikeScale;
    ctx.beginPath();
    ctx.moveTo(0, -31 * bikeScale);
    ctx.lineTo(-5 * bikeScale, -60 * bikeScale);
    ctx.lineTo(9 * bikeScale, -76 * bikeScale);
    ctx.lineTo(28 * bikeScale, -72 * bikeScale);
    ctx.lineTo(37 * bikeScale, -41 * bikeScale);
    ctx.stroke();
    ctx.strokeStyle = "#dd805e";
    ctx.lineWidth = 6 * bikeScale;
    ctx.beginPath(); ctx.moveTo(8 * bikeScale, -66 * bikeScale); ctx.lineTo(32 * bikeScale, -56 * bikeScale); ctx.stroke();
    ctx.fillStyle = "#263636";
    ctx.beginPath(); ctx.ellipse(8 * bikeScale, -83 * bikeScale, 12 * bikeScale, 13 * bikeScale, -.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f0d1a1";
    ctx.beginPath(); ctx.ellipse(10 * bikeScale, -83 * bikeScale, 6 * bikeScale, 8 * bikeScale, -.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#263636";
    ctx.beginPath(); ctx.arc(10 * bikeScale, -85 * bikeScale, 10 * bikeScale, Math.PI, Math.PI * 1.95); ctx.fill();
    ctx.restore();
  }

  function drawTrickText() {
    if (state.trickTime <= .68 && state.trickTime > .18) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = `900 ${Math.max(16, state.width * .034)}px Arial`;
      ctx.fillStyle = "#fff4d9";
      ctx.shadowColor = "#263636";
      ctx.shadowBlur = 8;
      ctx.fillText("COASTLINE FLIP!", state.width / 2, state.height * .28);
      ctx.restore();
    }
  }

  function render() {
    if (!ctx || !state.width || !state.height) return;
    ctx.clearRect(0, 0, state.width, state.height);
    if (state.scene === "stunt") drawStuntYard();
    else {
      drawSky();
      drawSkyline();
      drawScenery();
      drawRoad();
    }
    if (state.running) drawCollectibles();
    if (state.camera === "first" || !gl || !bikeProgram) {
      bikeCanvas.style.visibility = "hidden";
      drawBike();
    } else {
      bikeCanvas.style.visibility = "visible";
      ctx.fillStyle = "#26363644";
      ctx.beginPath();
      ctx.ellipse(state.width / 2 + state.x * 90, state.height * .87, 67, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawTrickText();
    drawBike3d();
    const readout = document.getElementById("speedReadout");
    if (readout) readout.innerHTML = `${String(Math.round(state.speed)).padStart(2, "0")}<small>MPH</small>`;
    const battery = document.getElementById("batteryReadout");
    if (battery) battery.textContent = `${Math.ceil(state.battery)}%`;
  }

  function ensureAudio() {
    if (!state.sound) return;
    if (!state.audio) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) {
        state.sound = false;
        document.getElementById("audioToggle").textContent = "♪ SOUND OFF";
        return;
      }
      const audio = new AudioContext();
      const oscillator = audio.createOscillator();
      const harmonic = audio.createOscillator();
      const gain = audio.createGain();
      const filter = audio.createBiquadFilter();
      oscillator.type = "sawtooth";
      harmonic.type = "triangle";
      filter.type = "lowpass";
      filter.frequency.value = 650;
      gain.gain.value = 0;
      oscillator.connect(filter);
      harmonic.connect(filter);
      filter.connect(gain);
      gain.connect(audio.destination);
      oscillator.start();
      harmonic.start();
      state.audio = { context: audio, oscillator, harmonic, gain, filter };
    }
    if (state.audio.context.state === "suspended") state.audio.context.resume();
  }

  function updateAudio() {
    if (!state.audio) return;
    const { context, oscillator, harmonic, gain, filter } = state.audio;
    const level = state.sound && state.running ? .006 + state.speed / state.maxSpeed * .035 : 0;
    const base = 54 + state.speed * 2.7;
    oscillator.frequency.setTargetAtTime(base, context.currentTime, .06);
    harmonic.frequency.setTargetAtTime(base * 1.51, context.currentTime, .06);
    filter.frequency.setTargetAtTime(170 + state.speed * 16, context.currentTime, .08);
    gain.gain.setTargetAtTime(level, context.currentTime, .12);
  }

  function showToast(message) {
    const el = document.getElementById("rideToast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove("show"), 1700);
  }

  function startRide() {
    if (state.running) return;
    state.running = true;
    state.wheelie = false;
    document.getElementById("wheelieButton").classList.remove("active");
    document.getElementById("startScreen").classList.add("hidden");
    ensureAudio();
    state.last = performance.now();
    requestAnimationFrame(loop);
    showToast("SUNSHORE COAST ROAD · RIDE FREE");
  }

  function trick() {
    if (!state.running) { showToast("Start your ride first"); return; }
    if (state.speed < 19) { showToast("Pick up a little speed for that trick"); return; }
    if (state.trickTime > 0) return;
    state.trickTime = .9;
    state.trickDone = false;
    state.score += Math.round(100 + state.speed * 4);
    document.getElementById("scoreReadout").textContent = state.score.toLocaleString();
  }

  function toggleCamera() {
    state.camera = state.camera === "third" ? "first" : "third";
    const text = state.camera === "third" ? "◉  Third person" : "◎  First person";
    document.getElementById("cameraButton").textContent = text;
    showToast(`${state.camera.toUpperCase()} VIEW`);
    render();
  }

  function toggleScene() {
    state.scene = state.scene === "stunt" ? "coast" : "stunt";
    const stunt = state.scene === "stunt";
    document.getElementById("locationText").textContent = state.scene === "stunt"
      ? "VOLT STUNT YARD / PRACTICE BAY" : "SUNSHORE CITY / COAST ROAD";
    document.getElementById("sceneButton").textContent = state.scene === "stunt"
      ? "↗  Coast road" : "▧  Stunt yard";
    document.getElementById("startEyebrow").textContent = stunt
      ? "VOLT STUNT YARD / PRACTICE BAY" : "SUNSHORE CITY IS YOURS";
    document.getElementById("startDescription").textContent = stunt
      ? "One ride. A hundred ways to style it." : "Hit the road. The coast is calling.";
    showToast(state.scene === "stunt" ? "WELCOME TO THE STUNT YARD" : "BACK TO THE COAST ROAD");
    render();
  }

  function ensureWheelieView() {
    if (state.camera === "first") {
      state.camera = "third";
      document.getElementById("cameraButton").textContent = "◉  Third person";
      showToast("THIRD-PERSON WHEELIE VIEW");
      render();
    }
  }

  function update(dt) {
    const keys = state.keys;
    const throttle = state.throttle || keys.has("w") || keys.has("arrowup");
    const brake = state.braking || keys.has("s") || keys.has("arrowdown");
    const steering = (keys.has("a") || keys.has("arrowleft") ? -1 : 0) +
      (keys.has("d") || keys.has("arrowright") ? 1 : 0) + state.touchSteer;
    state.steer = mix(state.steer, clamp(steering, -1, 1), clamp(dt * 5, 0, 1));
    const spec = bikes[state.bikeIndex];
    const acceleration = spec.accel * (throttle && state.battery > 0 ? 1 : 0) + (state.boost ? 52 : 0);
    if (throttle && state.battery > 0) state.speed += acceleration * dt * .34;
    else state.speed -= 5.3 * dt;
    if (brake) state.speed -= 33 * dt;
    state.speed = clamp(state.speed, 0, spec.top);
    if (state.speed > 5) {
      state.progress += state.speed * .44704 * dt * 1.7;
      state.x = clamp(state.x + state.steer * dt * (.55 + state.speed / spec.top * .65), -1.18, 1.18);
      state.battery = Math.max(0, state.battery - dt * (throttle ? .09 : .025) * state.speed / spec.top);
      state.score += Math.floor(state.speed * dt * .065);
    }
    if (brake && state.speed < 18) state.battery = Math.min(100, state.battery + dt * .35);
    if (state.trickTime > 0) {
      state.trickTime -= dt;
      state.trickRotation = (1 - Math.max(0, state.trickTime) / .9) * Math.PI * 2;
      if (!state.trickDone && state.trickTime <= .48) {
        state.trickDone = true;
        showToast("CLEAN LANDING · STYLE POINTS");
      }
      if (state.trickTime <= 0) {
        state.trickTime = 0;
        state.trickRotation = 0;
      }
    }
    state.sway += dt * (1 + state.speed / 18);
    document.getElementById("scoreReadout").textContent = state.score.toLocaleString();
    updateAudio();
  }

  function loop(now) {
    if (!state.running) return;
    const dt = Math.min(.04, Math.max(0, (now - state.last) / 1000));
    state.last = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  function setButtonHold(button, property) {
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      if (!state.running) startRide();
      if (property === "wheelie") ensureWheelieView();
      state[property] = true;
      button.setPointerCapture(event.pointerId);
      button.classList.add("active");
    });
    const release = () => { state[property] = false; button.classList.remove("active"); };
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  }

  const stick = document.getElementById("moveStick");
  const knob = stick.querySelector(".stick-knob");
  function moveStick(event) {
    const rect = stick.getBoundingClientRect();
    const dx = event.clientX - rect.left - rect.width / 2;
    const dy = event.clientY - rect.top - rect.height / 2;
    const max = rect.width * .32;
    const length = Math.min(max, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);
    state.touchSteer = clamp(dx / max, -1, 1);
    state.throttle = dy < -8;
    state.braking = dy > 15;
    knob.style.transform = `translate(${Math.cos(angle) * length}px,${Math.sin(angle) * length}px)`;
  }
  stick.addEventListener("pointerdown", event => {
    event.preventDefault();
    if (!state.running) startRide();
    stick.setPointerCapture(event.pointerId);
    moveStick(event);
  });
  stick.addEventListener("pointermove", event => {
    if (stick.hasPointerCapture(event.pointerId)) moveStick(event);
  });
  function releaseStick() {
    state.touchSteer = 0;
    state.throttle = false;
    state.braking = false;
    knob.style.transform = "";
  }
  stick.addEventListener("pointerup", releaseStick);
  stick.addEventListener("pointercancel", releaseStick);

  if (!createBikeRenderer()) bikeCanvas.style.display = "none";
  buildGarage();
  resize();
  document.getElementById("wheelieButton").classList.add("active");
  window.addEventListener("resize", resize);
  document.getElementById("startRide").addEventListener("click", startRide);
  document.getElementById("wheelieButton").addEventListener("click", event => {
    if (!state.running) startRide();
    state.wheelie = !state.wheelie;
    if (state.wheelie) ensureWheelieView();
    event.currentTarget.classList.toggle("active", state.wheelie);
    render();
    showToast(state.wheelie ? "WHEELIE MODE" : "WHEELS DOWN");
  });
  document.getElementById("trickButton").addEventListener("click", trick);
  document.getElementById("cameraButton").addEventListener("click", toggleCamera);
  document.getElementById("sceneButton").addEventListener("click", toggleScene);
  document.getElementById("audioToggle").addEventListener("click", event => {
    state.sound = !state.sound;
    event.currentTarget.textContent = state.sound ? "♪ SOUND ON" : "♪ SOUND OFF";
    event.currentTarget.setAttribute("aria-pressed", String(!state.sound));
    if (state.sound) ensureAudio();
    updateAudio();
  });
  document.querySelector('[data-touch="throttle"]').addEventListener("pointerdown", event => {
    if (!state.running) startRide();
    event.preventDefault();
  });
  setButtonHold(document.querySelector('[data-touch="throttle"]'), "throttle");
  setButtonHold(document.querySelector('[data-touch="brake"]'), "braking");
  setButtonHold(document.querySelector('[data-touch="wheelie"]'), "wheelie");
  document.querySelector('[data-touch="trick"]').addEventListener("click", trick);
  document.querySelector('[data-touch="camera"]').addEventListener("click", toggleCamera);

  document.addEventListener("keydown", event => {
    if (event.target instanceof Element && event.target.matches("input,textarea,select") || event.repeat) return;
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    state.keys.add(key);
    if (key === " " && state.running) {
      ensureWheelieView();
      state.wheelie = true;
    }
    if (key === "x") trick();
    if (key === "c") toggleCamera();
    if (!state.running && ["w", "arrowup"].includes(key)) startRide();
  });
  document.addEventListener("keyup", event => {
    const key = event.key.toLowerCase();
    state.keys.delete(key);
    if (key === " ") state.wheelie = false;
  });
  window.addEventListener("blur", () => {
    state.keys.clear();
    state.throttle = false;
    state.braking = false;
    state.wheelie = false;
  });
})();
