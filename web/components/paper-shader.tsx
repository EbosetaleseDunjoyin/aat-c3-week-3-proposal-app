'use client';
import { useEffect, useRef } from 'react';

const VERTEX = 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }';
// Slow folds of green paper: each pass bends the plane a little more, and light catches the ridges
const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float time;
void main() {
  vec2 p = gl_FragCoord.xy / size.y * 1.5;
  float t = time * 0.07;
  for (int i = 1; i < 5; i++) {
    float n = float(i);
    p += vec2(0.55 / n * sin(n * 1.4 * p.y + t + n), 0.45 / n * cos(n * 1.2 * p.x - t * 1.3));
  }
  float fold = 0.5 + 0.5 * sin(1.7 * p.x + 2.3 * p.y);
  vec3 color = mix(vec3(0.02, 0.18, 0.15), vec3(0.05, 0.42, 0.35), fold);
  color += vec3(1.0, 0.9, 0.4) * pow(fold, 16.0) * 0.1; // any brighter and white text on it is hard to read
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 128.0; // hides banding
  gl_FragColor = vec4(color, 1.0);
}`;

/** A moving backdrop. Without WebGL the plain green behind it shows; with reduced motion it is one still frame. */
export function PaperShader() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext('webgl');
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one triangle covers the canvas
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
    const size = gl.getUniformLocation(program, 'size');
    const time = gl.getUniformLocation(program, 'time');

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    function draw(now: number) {
      // Half the pixels is enough for something this soft, and it keeps laptops cool. Hidden on phones, where the size is 0.
      const [w, h] = [canvas.clientWidth >> 1, canvas.clientHeight >> 1];
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      if (w && h) {
        gl!.viewport(0, 0, w, h);
        gl!.uniform2f(size, w, h);
        gl!.uniform1f(time, still ? 20 : 20 + now / 1000);
        gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      }
      if (!still) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    const resized = new ResizeObserver(() => still && draw(0));
    resized.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}
