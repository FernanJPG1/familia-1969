const canvas = document.getElementById('landingBgCanvas');

if (canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = null;

  const pointer = {
    x: -9999,
    y: -9999,
    active: false,
  };

  const particles = [];

  function initParticles() {
    particles.length = 0;
    const count = Math.min(85, Math.max(32, Math.floor((width * height) / 18000)));
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.45,
        vy: (Math.random() - 0.5) * 0.45,
        r: Math.random() * 1.8 + 1.1,
        alpha: Math.random() * 0.45 + 0.35,
      });
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initParticles();
  }

  function drawFrame() {
    ctx.clearRect(0, 0, width, height);

    // Subtle mouse-following radial glow
    if (pointer.active) {
      const grad = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 300);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.26)');
      grad.addColorStop(0.5, 'rgba(37, 99, 235, 0.12)');
      grad.addColorStop(1, 'rgba(6, 11, 25, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    const maxDist = 135;
    const mouseDist = 180;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];

      if (!reducedMotion) {
        p.x += p.vx;
        p.y += p.vy;

        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        // Gentle mouse interaction
        if (pointer.active) {
          const dx = pointer.x - p.x;
          const dy = pointer.y - p.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < mouseDist) {
            const force = (1 - dist / mouseDist) * 0.025;
            p.vx += (dx / dist) * force;
            p.vy += (dy / dist) * force;
            // Clamp velocity
            const speed = Math.hypot(p.vx, p.vy);
            if (speed > 1.6) {
              p.vx = (p.vx / speed) * 1.6;
              p.vy = (p.vy / speed) * 1.6;
            }
          }
        }
      }

      // Draw particle
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(125, 211, 252, ${p.alpha})`;
      ctx.fill();

      // Connect nearby particles
      for (let j = i + 1; j < particles.length; j++) {
        const q = particles[j];
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d = Math.hypot(dx, dy);
        if (d < maxDist) {
          const lineAlpha = (1 - d / maxDist) * 0.22;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.strokeStyle = `rgba(56, 189, 248, ${lineAlpha})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      // Connect particle to mouse cursor
      if (pointer.active) {
        const md = Math.hypot(pointer.x - p.x, pointer.y - p.y);
        if (md < mouseDist) {
          const lineAlpha = (1 - md / mouseDist) * 0.42;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(pointer.x, pointer.y);
          ctx.strokeStyle = `rgba(56, 189, 248, ${lineAlpha})`;
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }
    }
  }

  function loop() {
    if (!document.hidden) {
      drawFrame();
    }
    if (!reducedMotion) {
      rafId = requestAnimationFrame(loop);
    }
  }

  window.addEventListener('resize', resize);
  window.addEventListener('mousemove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  });
  window.addEventListener('mouseleave', () => {
    pointer.active = false;
  });
  window.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches && e.touches[0]) {
        pointer.x = e.touches[0].clientX;
        pointer.y = e.touches[0].clientY;
        pointer.active = true;
      }
    },
    { passive: true }
  );
  window.addEventListener('touchend', () => {
    pointer.active = false;
  });

  resize();
  if (reducedMotion) {
    drawFrame();
  } else {
    rafId = requestAnimationFrame(loop);
  }
}
