(() => {
  const hero = document.querySelector(".hero");
  const canvas = hero?.querySelector(".hero-smoke");
  const logo = hero?.querySelector(":scope > img");
  const context = canvas?.getContext("2d", { alpha: true });

  if (!hero || !canvas || !logo || !context) return;

  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = motionPreference.matches;
  const sprites = [];
  const random = (min, max) => min + Math.random() * (max - min);

  function makeSprite() {
    const size = 96;
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = size;
    const spriteContext = sprite.getContext("2d");
    const image = spriteContext.createImageData(size, size);
    const fields = [12, 24, 48].map((gridSize) => {
      const values = new Float32Array(gridSize * gridSize);
      for (let i = 0; i < values.length; i++) values[i] = Math.random();
      return { gridSize, values };
    });

    const noiseAt = (field, x, y) => {
      const gx = x * (field.gridSize - 1);
      const gy = y * (field.gridSize - 1);
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = gx - x0;
      const ty = gy - y0;
      const at = (px, py) => field.values[py * field.gridSize + px];
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
      const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      return top * (1 - ty) + bottom * ty;
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1) - 0.5) * 2;
        const ny = (y / (size - 1) - 0.5) * 2;
        const radius = Math.sqrt(nx * nx + ny * ny);
        const edge = Math.max(0, 1 - radius);
        const turbulence = noiseAt(fields[0], x / size, y / size) * 0.45
          + noiseAt(fields[1], x / size, y / size) * 0.35
          + noiseAt(fields[2], x / size, y / size) * 0.2;
        const alpha = Math.pow(edge, 1.7) * Math.max(0, turbulence - 0.28) * 1.3;
        const index = (y * size + x) * 4;
        image.data[index] = 232;
        image.data[index + 1] = 54;
        image.data[index + 2] = 159;
        image.data[index + 3] = Math.round(Math.min(1, alpha) * 255);
      }
    }
    spriteContext.putImageData(image, 0, 0);
    return sprite;
  }

  for (let i = 0; i < 7; i++) sprites.push(makeSprite());

  let particles = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let startTime = 0;
  let frame = 0;
  let visible = false;

  function resize() {
    const logoBounds = logo.getBoundingClientRect();
    const heroBounds = hero.getBoundingClientRect();
    width = heroBounds.width;
    height = heroBounds.height;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const logoLeft = logoBounds.left - heroBounds.left;
    const logoRight = logoBounds.right - heroBounds.left;
    const logoBottom = logoBounds.bottom - heroBounds.top;
    const baseCount = width < 600 ? 44 : 72;
    particles = Array.from({ length: baseCount }, (_, index) => {
      const side = index % 2 === 0 ? -1 : 1;
      const u = 0.12 + Math.pow(Math.random(), 0.7) * 0.86;
      const cloudDepth = side < 0
        ? random(width * 0.02, width * 0.11)
        : random(width * 0.02, width * 0.11);
      const targetX = side < 0
        ? logoLeft - cloudDepth
        : logoRight + cloudDepth;
      return {
        side,
        u,
        targetX,
        targetY: random(Math.max(logoTop - height * 0.08, 40), Math.min(logoBottom + height * 0.11, height - 40)),
        startY: random(height * 0.12, Math.min(height * 0.78, logoBottom)),
        delay: random(0, 0.6),
        size: random(Math.max(34, width * 0.065), Math.max(58, width * 0.13)),
        opacity: random(0.55, 0.92),
        sprite: sprites[Math.floor(Math.random() * sprites.length)],
        phase: random(0, Math.PI * 2),
        bend: random(-0.09, 0.09) * width,
      };
    });
    draw(reducedMotion ? 2 : 0);
  }

  function draw(elapsed) {
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    const logoBounds = logo.getBoundingClientRect();
    const heroBounds = hero.getBoundingClientRect();
    const logoLeft = logoBounds.left - heroBounds.left;
    const logoRight = logoBounds.right - heroBounds.left;
    const logoTop = logoBounds.top - heroBounds.top;
    const logoBottom = logoBounds.bottom - heroBounds.top;
    const formation = Math.min(1, elapsed / 2);

    for (const particle of particles) {
      const progress = particle.u * Math.max(0, Math.min(1, (elapsed - particle.delay) / (2 - particle.delay)));
      const eased = 1 - Math.pow(1 - progress, 1.4);
      const startX = particle.side < 0 ? -particle.size * 0.45 : width + particle.size * 0.45;
      const endX = particle.targetX;
      const drift = formation < 1 ? 0 : Math.sin(elapsed * 0.12 + particle.phase) * 1.5;
      const x = startX + (endX - startX) * eased + Math.sin(eased * Math.PI) * particle.bend + drift;
      const y = particle.startY + (particle.targetY - particle.startY) * eased
        + Math.cos(elapsed * 0.1 + particle.phase) * (formation < 1 ? 0 : Math.min(12, particle.size * 0.08));
      const scale = 0.16 + eased * 0.84;
      const size = particle.size * scale;
      let opacity = particle.opacity * (0.32 + formation * 0.68);

      if (x > logoLeft && x < logoRight && y > logoTop && y < logoBottom) opacity *= 0.18;
      const endFade = Math.max(0.12, 1 - Math.max(0, eased - 0.82) * 3);
      const topFade = Math.max(0, Math.min(1, y / (height * 0.16)));
      opacity *= topFade;
      opacity *= endFade;

      context.globalAlpha = Math.min(1, opacity * 1.35);
      context.drawImage(particle.sprite, x - size / 2, y - size / 2, size, size);
    }
    context.globalAlpha = 1;
  }

  function animate(now) {
    if (!visible || reducedMotion) return;
    if (!startTime) startTime = now;
    draw((now - startTime) / 1000);
    frame = window.requestAnimationFrame(animate);
  }

  function setVisible(isVisible) {
    visible = isVisible;
    if (visible && !reducedMotion && !frame) frame = window.requestAnimationFrame(animate);
    if (!visible && frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    if (visible && reducedMotion) draw(2);
  }

  motionPreference.addEventListener("change", (event) => {
    reducedMotion = event.matches;
    if (reducedMotion && frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
      draw(2);
    } else if (visible && !frame) {
      startTime = 0;
      frame = window.requestAnimationFrame(animate);
    }
  });
  new ResizeObserver(resize).observe(hero);
  new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting)).observe(hero);
  window.addEventListener("resize", resize, { passive: true });
  resize();
})();
