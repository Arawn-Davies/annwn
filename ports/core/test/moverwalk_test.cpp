// What moves, gone over in C++ (moverwalk.h): a small scene of three.js's kind, placed and noted as port.ts's moversFrame would.
#include "../src/moverwalk.h"

#include <cmath>
#include <cstdio>
#include <string>

static int wrong = 0;
static void check(bool ok, const char* what) {
  if (!ok) std::printf("WRONG: %s\n", what), wrong++;
}
static bool near(double a, double b) { return std::fabs(a - b) < 1e-6; }

static const char* const SCENE = R"(
  const mat = () => ({ elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] });
  const node = (x, y, z, more = {}) => ({ visible: true, matrixAutoUpdate: true, matrixWorldAutoUpdate: true, position: { x, y, z },
    quaternion: { _x: 0, _y: 0, _z: 0, _w: 1 }, scale: { x: 1, y: 1, z: 1 }, matrix: mat(), matrixWorld: mat(), children: [], userData: {}, ...more });
  const mesh = (x, y, z, id, more = {}) => node(x, y, z, { isMesh: true, mover: id, material: { transparent: false, opacity: 0.5, color: { r: 0.5, g: 0.25, b: 0 } }, ...more });
  const h = Math.SQRT1_2;
  var asked = [], bent = 0;
  var rules = (m) => { asked.push(m.name); return m.name === 'new' ? 9 : -1; };
  var radius = (c) => (c.userData.cullRadius = 1);
  // a car turned a quarter to the left at (100, 2, 50), its wheel a metre in front of it; a hidden part, and what hangs from it
  const car = node(100, 2, 50, { quaternion: { _x: 0, _y: h, _z: 0, _w: h } });
  const wheel = mesh(0, 0, -1, 3), door = mesh(1, 0, 0, 3, { material: { transparent: true, opacity: 0.5, isMeshBasicMaterial: true, color: { r: 1, g: 0.25, b: 0.1 } } });
  const hidden = mesh(0, 0, 0, 4, { visible: false });
  hidden.children.push(mesh(0, 0, 0, 5));
  car.userData.bend = () => { bent++; };
  car.children.push(wheel, door, hidden, mesh(0, 5, 0, undefined, { name: 'new' }), mesh(0, 0, 0, 6, { name: 'lamps', userData: { still: true } }));
  // copies: one here, one scaled to nothing, one out of sight
  const at = (x, s) => [s,0,0,0, 0,s,0,0, 0,0,s,0, x,0,0,1];
  const copies = mesh(10, 0, 0, 7, { isInstancedMesh: true, count: 3, instanceMatrix: { array: new Float32Array([...at(1, 1), ...at(2, 0), ...at(5000, 1)]) },
    instanceColor: { array: new Float32Array([1, 0.5, 0.25, 1, 1, 1, 1, 1, 1]) } });
  const far = mesh(9000, 0, 0, 8);
  // one placed by hand: its own matrix as it's been set
  const set = mesh(7, 7, 7, 10, { matrixAutoUpdate: false });
  set.matrix.elements[12] = 42;
  var movers = node(0, 0, 0);
  movers.children.push(car, copies, far, set);
  var wheelAt = () => wheel.matrixWorld.elements.join();
)";

int main() {
  JSRuntime* rt = JS_NewRuntime();
  JSContext* ctx = JS_NewContext(rt);
  JSValue made = JS_Eval(ctx, SCENE, std::char_traits<char>::length(SCENE), "scene", JS_EVAL_TYPE_GLOBAL);
  check(!JS_IsException(made), "the scene's made");
  JSValue global = JS_GetGlobalObject(ctx);
  const auto get = [&](const char* name) { return JS_GetPropertyStr(ctx, global, name); };
  JSValue movers = get("movers"), rules = get("rules"), radius = get("radius");
  MoverWalk walk;
  walk.take(ctx);
  walk.baked(3, 0.5, 0.5, 0);
  const auto find = [&](int id) -> const MoverWalk::Draw* {
    for (const auto& d : walk.draws)
      if (d.id == id) return &d;
    return nullptr;
  };
  for (int frame = 0; frame < 2; frame++) {  // (the same again the next one, nothing left over)
    walk.begin();
    check(walk.all(ctx, movers, rules, radius, 0, 0), "nothing threw");
    const auto* parts = find(3);
    check(parts && parts->matrices.size() == 32 && parts->colours.size() == 6, "the wheel and the door, the one shape");
    if (parts && parts->matrices.size() == 32) {
      // (facing -x once it's turned: a metre in front is a metre along -x)
      check(near(parts->matrices[12], 99) && near(parts->matrices[13], 2) && near(parts->matrices[14], 50), "the wheel's where the car's turned it to");
      check(near(parts->matrices[28], 100) && near(parts->matrices[30], 49), "and the door");
      check(near(parts->colours[0], 1) && near(parts->colours[1], 0.5) && near(parts->colours[2], 1), "its colour against the one it was sent in");
      check(near(parts->alpha, 0.5) && parts->unlit, "seen through, and its own light");
    }
    check(!find(4) && !find(5), "nothing hidden, nor what hangs from it");
    check(find(9) && find(9)->matrices.size() == 16 && near(find(9)->matrices[13], 7), "a new one, by the number it's given");
    check(!find(6), "nor one the rules see to themselves");
    const auto* copies = find(7);
    check(copies && copies->matrices.size() == 16 && near(copies->matrices[12], 11) && near(copies->colours[1], 0.5), "the one copy there's to see");
    check(!find(8), "nothing miles off");
    check(find(10) && near(find(10)->matrices[12], 42), "one placed by hand where it was put");
  }
  const auto text = [&](const char* code) {
    JSValue v = JS_Eval(ctx, code, std::char_traits<char>::length(code), "ask", JS_EVAL_TYPE_GLOBAL);
    const char* s = JS_ToCString(ctx, v);
    std::string out = s ? s : "";
    JS_FreeCString(ctx, s);
    JS_FreeValue(ctx, v);
    return out;
  };
  check(text("asked.join()") == "new,lamps,new,lamps", "only those two asked about");
  check(text("String(bent)") == "2", "a figure's bones bent once a frame");
  check(text("wheelAt().split(',').slice(12).map((n) => Math.round(n)).join()") == "99,2,50,1", "the script's own matrices filled in");
  JS_FreeValue(ctx, JS_Eval(ctx, "rules = () => { throw new Error('no'); }", 40, "ask", JS_EVAL_TYPE_GLOBAL));
  JSValue throws = get("rules");
  walk.begin();
  check(!walk.all(ctx, movers, throws, radius, 0, 0), "one that throws says so");
  JS_FreeValue(ctx, JS_GetException(ctx));
  walk.drop(ctx);
  for (JSValue v : {made, movers, rules, radius, throws, global}) JS_FreeValue(ctx, v);
  JS_FreeContext(ctx);
  JS_FreeRuntime(rt);  // (which says if anything was never let go of)
  std::printf(wrong ? "moverwalk: %d wrong\n" : "moverwalk: placed, noted and coloured as the rules would\n", wrong);
  return wrong ? 1 : 0;
}
