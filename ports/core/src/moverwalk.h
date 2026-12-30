// Everything that moves, gone over once a frame: where each thing shown is worked out from the rules' own scene (three.js's
// objects, in QuickJS) and noted for drawing. It's port.ts's moversFrame, but for what only the rules can do (a shape not
// seen before, a skirt in a stride, a body's bones), which each is asked for by name: a hundred things on a street, of a
// dozen parts apiece, were a quarter of all the script a frame.
#pragma once

#include <quickjs.h>

#include <unordered_map>
#include <vector>

class MoverWalk {
 public:
  struct Draw {
    int id;
    std::vector<float> matrices, colours;
    float alpha = 1;
    bool unlit = false;
  };
  /** Everything to draw this frame, in the order it was come to. */
  std::vector<Draw> draws;

  void take(JSContext* ctx);
  void drop(JSContext* ctx);
  /** A new frame. */
  void begin();
  /**
   * `root` and all that's shown under it: placed (each one's matrix and matrixWorld, as three.js would have them), then noted
   * for drawing. `rules(mesh)` is asked for any it hasn't a number for (`mover`) or that's more than its shape and place: it
   * says which number to draw it as, or -1 not to. False: one of the rules' own threw.
   */
  bool walk(JSContext* ctx, JSValueConst root, JSValueConst rules, double camX, double camZ);
  /** All of `movers`' children near enough to be seen from there (all, with NaN); `radius(child)` is half a thing's length. */
  bool all(JSContext* ctx, JSValueConst movers, JSValueConst rules, JSValueConst radius, double camX, double camZ);
  /** The colour a shape was sent in: what it's drawn in is against that. */
  void baked(int id, double r, double g, double b) { baked_[id] = {r, g, b}; }
  void forget(int id) { baked_.erase(id); }

 private:
  struct Colour {
    double r, g, b;
  };
  struct Node {
    JSValue object;
    double world[16];
  };
  enum Name : int;
  void place(JSContext* ctx, JSValue object, const double* parent);  // (the object is its own from here)
  bool note(JSContext* ctx, const Node& node, JSValueConst rules, double camX, double camZ);
  Draw& drawOf(int id);

  std::vector<JSAtom> names_;
  std::vector<Node> nodes_;
  std::vector<int> slots_;  // by id: which of `draws`, one more than it is (0: not this frame)
  std::unordered_map<int, Colour> baked_;
};
