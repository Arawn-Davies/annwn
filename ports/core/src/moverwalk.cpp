#include "moverwalk.h"

#include <algorithm>
#include <cmath>
#include <cstring>

enum MoverWalk::Name : int {
  VISIBLE, AUTO, WORLD_AUTO, POSITION, QUATERNION, SCALE, X, Y, Z, QX, QY, QZ, QW, MATRIX, WORLD, ELEMENTS, CHILDREN, LENGTH, DATA, BEND, DRAPE, BENT, STILL,
  IS_MESH, IS_INSTANCED, MOVER, MATERIAL, TRANSPARENT, OPACITY, BASIC, COLOR, R, G, B, INSTANCE_MATRIX, INSTANCE_COLOR, ARRAY, COUNT, CULL_RADIUS, CULL_AT, NAMES
};

namespace {
const char* const SPELT[] = {"visible", "matrixAutoUpdate", "matrixWorldAutoUpdate", "position", "quaternion", "scale", "x", "y", "z", "_x", "_y", "_z", "_w", "matrix", "matrixWorld", "elements", "children", "length", "userData", "bend", "drape", "bent", "still",
                             "isMesh", "isInstancedMesh", "mover", "material", "transparent", "opacity", "isMeshBasicMaterial", "color", "r", "g", "b", "instanceMatrix", "instanceColor", "array", "count", "cullRadius", "cullAt"};

/** A value got from the script, let go of at the end. */
struct Held {
  JSContext* ctx;
  JSValue v;
  Held(JSContext* c, JSValue value) : ctx(c), v(value) {}
  Held(const Held&) = delete;
  Held& operator=(const Held&) = delete;
  ~Held() { JS_FreeValue(ctx, v); }
  operator JSValueConst() const { return v; }
};

double number(JSContext* ctx, JSValueConst of, JSAtom name) {
  JSValue v = JS_GetProperty(ctx, of, name);
  double n = NAN;
  if (JS_IsNumber(v)) JS_ToFloat64(ctx, &n, v);
  JS_FreeValue(ctx, v);
  return n;
}
bool truth(JSContext* ctx, JSValueConst of, JSAtom name) {
  JSValue v = JS_GetProperty(ctx, of, name);
  const bool is = JS_ToBool(ctx, v) > 0;
  JS_FreeValue(ctx, v);
  return is;
}
void read(JSContext* ctx, JSValueConst elements, double* m) {
  for (uint32_t k = 0; k < 16; k++) {
    JSValue v = JS_GetPropertyUint32(ctx, elements, k);
    m[k] = 0;
    JS_ToFloat64(ctx, &m[k], v);
    JS_FreeValue(ctx, v);
  }
}
void write(JSContext* ctx, JSValueConst elements, const double* m) {
  for (uint32_t k = 0; k < 16; k++) JS_SetPropertyUint32(ctx, elements, k, JS_NewFloat64(ctx, m[k]));
}
template <typename A, typename B>
void times(const A* a, const B* b, double* out) {
  for (int c = 0; c < 4; c++)
    for (int r = 0; r < 4; r++) out[c * 4 + r] = double(a[r]) * double(b[c * 4]) + double(a[4 + r]) * double(b[c * 4 + 1]) + double(a[8 + r]) * double(b[c * 4 + 2]) + double(a[12 + r]) * double(b[c * 4 + 3]);
}
/** The numbers of an instanced attribute's array (null: not floats). */
const float* floats(JSContext* ctx, JSValueConst array, size_t& count) {
  size_t offset = 0, bytes = 0, each = 0, whole = 0;
  Held buffer(ctx, JS_GetTypedArrayBuffer(ctx, array, &offset, &bytes, &each));
  if (JS_IsException(buffer.v)) {
    JS_FreeValue(ctx, JS_GetException(ctx));
    return nullptr;
  }
  uint8_t* data = JS_GetArrayBuffer(ctx, &whole, buffer);
  if (!data || each != sizeof(float)) return nullptr;
  count = bytes / each;
  return reinterpret_cast<const float*>(data + offset);
}
}  // namespace

void MoverWalk::take(JSContext* ctx) {
  static_assert(sizeof SPELT / sizeof *SPELT == NAMES, "a name for each");
  for (const char* name : SPELT) names_.push_back(JS_NewAtom(ctx, name));
}

void MoverWalk::drop(JSContext* ctx) {
  for (JSAtom a : names_) JS_FreeAtom(ctx, a);
  names_.clear();
}

void MoverWalk::begin() {
  for (const Draw& d : draws) slots_[size_t(d.id)] = 0;
  draws.clear();
}

MoverWalk::Draw& MoverWalk::drawOf(int id) {
  if (slots_.size() <= size_t(id)) slots_.resize(size_t(id) + 256);
  int& slot = slots_[size_t(id)];
  if (!slot) {
    draws.push_back({id, {}, {}});
    slot = int(draws.size());
  }
  return draws[size_t(slot - 1)];
}

void MoverWalk::place(JSContext* ctx, JSValue object, const double* parent) {
  const JSAtom* n = names_.data();
  const size_t at = nodes_.size();
  nodes_.push_back({object, {}});
  double local[16], world[16];
  {
    Held matrix(ctx, JS_GetProperty(ctx, object, n[MATRIX])), own(ctx, JS_GetProperty(ctx, matrix, n[ELEMENTS]));
    if (truth(ctx, object, n[AUTO])) {
      Held p(ctx, JS_GetProperty(ctx, object, n[POSITION])), q(ctx, JS_GetProperty(ctx, object, n[QUATERNION])), s(ctx, JS_GetProperty(ctx, object, n[SCALE]));
      const double x = number(ctx, q, n[QX]), y = number(ctx, q, n[QY]), z = number(ctx, q, n[QZ]), w = number(ctx, q, n[QW]), sx = number(ctx, s, n[X]), sy = number(ctx, s, n[Y]), sz = number(ctx, s, n[Z]);
      const double x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
      const double to[16] = {(1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0, (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0, (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0, number(ctx, p, n[X]), number(ctx, p, n[Y]), number(ctx, p, n[Z]), 1};
      std::memcpy(local, to, sizeof local);
      write(ctx, own, local);
    } else read(ctx, own, local);
    Held matrixWorld(ctx, JS_GetProperty(ctx, object, n[WORLD])), placed(ctx, JS_GetProperty(ctx, matrixWorld, n[ELEMENTS]));
    if (truth(ctx, object, n[WORLD_AUTO])) {
      times(parent, local, world);
      write(ctx, placed, world);
    } else read(ctx, placed, world);
  }
  std::memcpy(nodes_[at].world, world, sizeof world);
  Held children(ctx, JS_GetProperty(ctx, object, n[CHILDREN]));
  int64_t count = 0;
  JS_GetLength(ctx, children, &count);
  for (int64_t k = 0; k < count; k++) {
    JSValue child = JS_GetPropertyUint32(ctx, children, uint32_t(k));
    if (truth(ctx, child, n[VISIBLE])) place(ctx, child, world);
    else JS_FreeValue(ctx, child);
  }
}

bool MoverWalk::note(JSContext* ctx, const Node& node, JSValueConst rules, double camX, double camZ) {
  const JSAtom* n = names_.data();
  JSValueConst o = node.object;
  Held data(ctx, JS_GetProperty(ctx, o, n[DATA]));
  {
    Held bend(ctx, JS_GetProperty(ctx, data, n[BEND]));  // (a figure's bones, to how it stands)
    if (JS_IsFunction(ctx, bend)) {
      Held done(ctx, JS_Call(ctx, bend, data, 0, nullptr));
      if (JS_IsException(done.v)) return false;
    }
  }
  if (!truth(ctx, o, n[IS_MESH])) return true;
  double number_ = number(ctx, o, n[MOVER]);
  const bool still = truth(ctx, data, n[STILL]);
  if (still && number_ >= 0 && number(ctx, o, n[COUNT]) == 0) return true;  // (bullet holes, blood: none yet)
  {
    Held drape(ctx, JS_GetProperty(ctx, data, n[DRAPE])), bent(ctx, JS_GetProperty(ctx, data, n[BENT]));
    if (std::isnan(number_) || !JS_IsUndefined(drape.v) || !JS_IsUndefined(bent.v) || still) {
      Held said(ctx, JS_Call(ctx, rules, JS_UNDEFINED, 1, &o));
      if (JS_IsException(said.v)) return false;
      number_ = -1;
      if (JS_IsNumber(said.v)) JS_ToFloat64(ctx, &number_, said);
    }
  }
  if (!(number_ >= 0)) return true;
  const int id = int(number_);
  Held material(ctx, JS_GetProperty(ctx, o, n[MATERIAL]));
  // see-through (flames, smoke): its opacity, unlit, and its colour now against the one first sent
  float alpha = 1;
  bool unlit = false;
  if (JS_IsObject(material.v)) {
    if (truth(ctx, material, n[TRANSPARENT])) alpha = float(number(ctx, material, n[OPACITY]));
    unlit = truth(ctx, material, n[BASIC]);
  }
  Draw& d = drawOf(id);
  d.alpha = std::isnan(alpha) ? 1 : alpha;
  d.unlit = unlit;
  if (truth(ctx, o, n[IS_INSTANCED])) {
    // each copy: the mesh's place times the copy's own, in its own colour
    Held im(ctx, JS_GetProperty(ctx, o, n[INSTANCE_MATRIX])), array(ctx, JS_GetProperty(ctx, im, n[ARRAY]));
    Held ic(ctx, JS_GetProperty(ctx, o, n[INSTANCE_COLOR]));
    size_t room = 0, dyed = 0;
    const float* ms = floats(ctx, array, room);
    const float* cs = nullptr;
    if (JS_IsObject(ic.v)) {
      Held colours(ctx, JS_GetProperty(ctx, ic, n[ARRAY]));
      cs = floats(ctx, colours, dyed);
    }
    const double count = number(ctx, o, n[COUNT]);
    for (size_t k = 0; ms && double(k) < count && (k + 1) * 16 <= room; k++) {
      const float* one = ms + k * 16;
      if (one[0] == 0 && one[5] == 0 && one[10] == 0) continue;  // hidden (scaled to nothing)
      double each[16];
      times(node.world, one, each);
      // too far off to see (the pickups are all over the map): left out, a bigger one from further off (a bomb's cloud)
      const double off = std::isfinite(camX) ? std::hypot(each[12] - camX, each[14] - camZ) : 0;
      if (off > 600) {
        const auto along = [&](int c) { return each[c] * each[c] + each[c + 1] * each[c + 1] + each[c + 2] * each[c + 2]; };
        if (off > 540 + 60 * std::sqrt(std::max({along(0), along(4), along(8)}))) continue;
      }
      d.matrices.insert(d.matrices.end(), each, each + 16);
      if (cs && (k + 1) * 3 <= dyed) d.colours.insert(d.colours.end(), cs + k * 3, cs + k * 3 + 3);
      else d.colours.insert(d.colours.end(), 3, 1.0f);
    }
    return true;
  }
  d.matrices.insert(d.matrices.end(), node.world, node.world + 16);
  float tint[3] = {1, 1, 1};
  if (const auto base = baked_.find(id); base != baked_.end() && JS_IsObject(material.v)) {
    Held colour(ctx, JS_GetProperty(ctx, material, n[COLOR]));
    if (JS_IsObject(colour.v)) {
      const auto against = [](double now, double was) { return was != 0 ? float(now / was) : 1.0f; };
      tint[0] = against(number(ctx, colour, n[R]), base->second.r);
      tint[1] = against(number(ctx, colour, n[G]), base->second.g);
      tint[2] = against(number(ctx, colour, n[B]), base->second.b);
    }
  }
  d.colours.insert(d.colours.end(), tint, tint + 3);
  return true;
}

bool MoverWalk::walk(JSContext* ctx, JSValueConst root, JSValueConst rules, double camX, double camZ) {
  static const double HERE[16] = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1};
  nodes_.clear();
  place(ctx, JS_DupValue(ctx, root), HERE);
  bool well = true;
  for (size_t k = 0; k < nodes_.size(); k++) {
    if (well) well = note(ctx, nodes_[k], rules, camX, camZ);
    JS_FreeValue(ctx, nodes_[k].object);
  }
  nodes_.clear();
  return well;
}

bool MoverWalk::all(JSContext* ctx, JSValueConst movers, JSValueConst rules, JSValueConst radius, double camX, double camZ) {
  const JSAtom* n = names_.data();
  Held children(ctx, JS_GetProperty(ctx, movers, n[CHILDREN]));
  int64_t count = 0;
  JS_GetLength(ctx, children, &count);
  for (int64_t k = 0; k < count; k++) {
    Held child(ctx, JS_GetPropertyUint32(ctx, children, uint32_t(k)));
    if (!truth(ctx, child, n[VISIBLE])) continue;
    if (std::isfinite(camX)) {
      Held data(ctx, JS_GetProperty(ctx, child, n[DATA]));
      double r = number(ctx, data, n[CULL_RADIUS]);
      if (std::isnan(r)) {
        JSValueConst one = child;
        Held said(ctx, JS_Call(ctx, radius, JS_UNDEFINED, 1, &one));
        if (JS_IsException(said.v)) return false;
        JS_ToFloat64(ctx, &r, said);
      }
      Held stands(ctx, JS_GetProperty(ctx, data, n[CULL_AT])), at(ctx, JS_IsObject(stands.v) ? JS_DupValue(ctx, stands) : JS_GetProperty(ctx, child, n[POSITION]));  // (where it is, if not at its own place)
      if (std::hypot(number(ctx, at, n[X]) - camX, number(ctx, at, n[Z]) - camZ) > 600 + r * 60) continue;
    }
    if (!walk(ctx, child, rules, camX, camZ)) return false;
  }
  return true;
}
