const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_cam;
uniform vec2 u_viewport;
uniform float u_zoom;
uniform float u_scale;
uniform int u_theme;
uniform int u_layer_count;
uniform highp sampler2D u_layers;

const uint FLAG_AUTO_INVERT = 1u;
const uint FLAG_OVERLAY = 2u;
const uint FLAG_DIFF_CHANGE = 4u;
const uint FLAG_MARKUP = 8u;
const uint DIFF_ADDED_LAYER = 2u;

vec2 worldToScreen(vec2 rtc) {
  vec2 delta = (rtc - u_cam) * u_zoom;
  return vec2(u_viewport.x * 0.5 + delta.x, u_viewport.y * 0.5 - delta.y);
}

vec2 screenToNdc(vec2 px) {
  return vec2(
    (px.x / max(u_viewport.x, 1.0)) * 2.0 - 1.0,
    1.0 - (px.y / max(u_viewport.y, 1.0)) * 2.0
  );
}

vec4 layerStyle(uint layer) {
  int index = min(int(layer), max(u_layer_count, 1) - 1);
  return texelFetch(u_layers, ivec2(index % 256, index / 256), 0);
}

vec4 applyColorRules(vec4 base, uint flags, uint layer, vec4 style) {
  vec4 col = base;
  if ((flags & FLAG_OVERLAY) != 0u) {
    if (u_theme == 0) {
      return base;
    }
    if ((flags & FLAG_MARKUP) != 0u) {
      return vec4(0.86, 0.19, 0.27, base.a);
    }
    return vec4(base.rgb * 0.52, base.a);
  }
  if (u_theme != 0 && (flags & FLAG_DIFF_CHANGE) != 0u) {
    vec3 added = vec3(29.0, 78.0, 216.0);
    vec3 removed = vec3(190.0, 18.0, 60.0);
    col = vec4((layer == DIFF_ADDED_LAYER ? added : removed) / 255.0, col.a);
  } else if (u_theme == 2) {
    col = vec4(vec3(11.0, 18.0, 32.0) / 255.0, col.a);
  } else if (u_theme == 1) {
    if ((flags & FLAG_AUTO_INVERT) != 0u) {
      col = vec4(0.08, 0.11, 0.16, col.a);
    } else {
      float luma = dot(col.rgb, vec3(0.299, 0.587, 0.114));
      if (luma > 0.70) {
        col = vec4(col.rgb * 0.66, col.a);
      }
    }
  }
  if (style.g > 0.5) {
    float gray = dot(col.rgb, vec3(0.299, 0.587, 0.114));
    col = vec4(vec3(gray), col.a * 0.38);
  }
  return col;
}
`;

export const LINE_VERTEX_SHADER = `${COMMON}
layout(location = 0) in vec4 a_points;
layout(location = 1) in vec4 a_color;
layout(location = 2) in vec3 a_stroke;
layout(location = 3) in uvec2 a_meta;
out vec4 v_color;
out float v_edge;
out float v_half;
out float v_along;
flat out int v_pattern;
flat out float v_pattern_scale;

void main() {
  uint layer = a_meta.x;
  uint flags = a_meta.y >> 12u;
  bool overlay = (flags & FLAG_OVERLAY) != 0u;
  vec4 style = layerStyle(layer);
  if (!overlay && style.r < 0.5) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    v_color = vec4(0.0);
    v_edge = 0.0;
    v_half = 0.0;
    v_along = 0.0;
    v_pattern = 0;
    v_pattern_scale = 1.0;
    return;
  }
  vec2 s0 = worldToScreen(a_points.xy);
  vec2 s1 = worldToScreen(a_points.zw);
  vec2 dir = s1 - s0;
  float len = max(length(dir), 0.0001);
  vec2 tangent = dir / len;
  vec2 normal = vec2(-tangent.y, tangent.x);
  float widthScale = overlay ? 1.0 : max(style.b * 255.0 / 64.0, 0.25);
  float gain = (u_theme == 2 && !overlay) ? 1.45 : 1.0;
  float halfWidth = max(a_stroke.x * gain * widthScale * u_scale * 0.5, 0.38);
  float expand = halfWidth + 0.75;
  int corner = gl_VertexID % 6;
  float endT = (corner == 1 || corner == 2 || corner == 4) ? 1.0 : 0.0;
  float side = (corner == 2 || corner == 4 || corner == 5) ? 1.0 : -1.0;
  vec2 base = mix(s0, s1, endT) + tangent * ((endT * 2.0 - 1.0) * 0.5);
  vec2 px = base + normal * (side * expand);
  gl_Position = vec4(screenToNdc(px), 0.0, 1.0);
  v_color = applyColorRules(a_color, flags, layer, style);
  v_edge = side * expand;
  v_half = halfWidth;
  v_along = a_stroke.y + length(a_points.zw - a_points.xy) * endT;
  v_pattern = overlay ? 0 : int(a_meta.y & 4095u);
  v_pattern_scale = a_stroke.z;
}
`;

export const LINE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform float u_zoom;
uniform int u_pattern_count;
uniform highp sampler2D u_patterns;
in vec4 v_color;
in float v_edge;
in float v_half;
in float v_along;
flat in int v_pattern;
flat in float v_pattern_scale;
out vec4 o_color;

bool dashVisible(float along, int index, float patternScale) {
  if (index == 0 || index >= u_pattern_count) {
    return true;
  }
  vec4 e0 = texelFetch(u_patterns, ivec2(0, index), 0);
  vec4 e1 = texelFetch(u_patterns, ivec2(1, index), 0);
  vec4 info = texelFetch(u_patterns, ivec2(2, index), 0);
  int count = int(info.x + 0.5);
  float total = info.y;
  if (count == 0 || total <= 0.00001) {
    return true;
  }
  float period = total * max(patternScale, 0.0001);
  if (period * u_zoom < 2.5) {
    return true;
  }
  float phase = fract(max(along, 0.0) / period) * total;
  float cursor = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= count) {
      break;
    }
    float elem = i < 4 ? e0[i] : e1[i - 4];
    float span = abs(elem) <= 0.00001 ? 0.2 : abs(elem);
    if (phase < cursor + span) {
      return elem >= 0.0;
    }
    cursor += span;
  }
  return false;
}

void main() {
  if (!dashVisible(v_along, v_pattern, v_pattern_scale)) {
    discard;
  }
  float dist = abs(v_edge);
  float aa = 1.0 - smoothstep(max(v_half - 0.30, 0.0), v_half + 0.55, dist);
  float alpha = v_color.a * aa;
  if (alpha <= 0.002) {
    discard;
  }
  o_color = vec4(v_color.rgb * alpha, alpha);
}
`;

export const TRIANGLE_VERTEX_SHADER = `${COMMON}
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_color;
layout(location = 2) in uvec2 a_meta;
out vec4 v_color;

void main() {
  uint layer = a_meta.x;
  uint flags = a_meta.y & 255u;
  bool overlay = (flags & FLAG_OVERLAY) != 0u;
  vec4 style = layerStyle(layer);
  if (!overlay && style.r < 0.5) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    v_color = vec4(0.0);
    return;
  }
  gl_Position = vec4(screenToNdc(worldToScreen(a_pos)), 0.0, 1.0);
  v_color = applyColorRules(a_color, flags, layer, style);
}
`;

export const TRIANGLE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec4 v_color;
out vec4 o_color;

void main() {
  float alpha = v_color.a;
  if (alpha <= 0.002) {
    discard;
  }
  o_color = vec4(v_color.rgb * alpha, alpha);
}
`;

export const VECTOR_SHADER_SOURCES = [
  LINE_VERTEX_SHADER,
  LINE_FRAGMENT_SHADER,
  TRIANGLE_VERTEX_SHADER,
  TRIANGLE_FRAGMENT_SHADER,
] as const;
