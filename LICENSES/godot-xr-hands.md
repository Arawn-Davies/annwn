# Godot XR Tools' hands

`src/npc/handSkin.json` (the skin of everyone's hands: nails, folds, the lines of the palm) is derived from the hand models of
[Godot XR Tools](https://github.com/GodotVR/godot-xr-tools/tree/6c6189bdfcdf855052ef1aeb9f3e0ec4c7a7eb60/addons/godot-xr-tools/hands),
by DigitalN8m4r3 (Miodrag Sejic), who has waived all rights to them under [CC0 1.0 Universal](MakeHuman-CC0.md).

What's used: `model/Hand_Nails_R.gltf`, and the pictures `caucasian_realistic_baseColor.png`, `african_realistic_baseColor.png`
and `hands_normal.png`. `scripts/body/make_hand_skin.ts` lays them over the hands of the game's own body (MakeHuman's, see
[MakeHuman.md](MakeHuman.md)) and keeps how light, how red and how creased the skin is at each point. Neither the model nor
the pictures are in the game.
