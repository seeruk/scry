# The test world's scenes, for what the debug world's grid doesn't show: fluids next to other
# blocks, biomes' colours, light, named banners, and the ground under the areas in layers.json.
# They're in an empty world, west of where the grid is in the other, with the ground at Y 63.

# Nothing changes by itself, e.g. grass spreading, or ice melting near light
gamerule random_tick_speed 0

# Water and lava spreading out on flat ground, at every level
fill -188 63 0 -172 63 16 stone
setblock -180 64 8 water
fill -166 63 2 -154 63 14 stone
setblock -160 64 8 lava

# Water falling from the top of a pillar, then spreading out
fill -189 63 19 -171 63 37 stone
fill -180 64 28 -180 69 28 stone
setblock -180 70 28 water

# A pool, 3 deep, with blocks in it
fill -166 61 20 -152 64 34 stone
fill -165 62 21 -153 64 33 water
# Blocks that water is drawn differently against, then stone for comparison
fill -164 62 23 -164 65 23 glass
fill -162 62 23 -162 65 23 oak_leaves[persistent=true,waterlogged=true]
fill -160 62 23 -160 65 23 ice
fill -158 62 23 -158 65 23 slime_block
fill -156 62 23 -156 65 23 copper_grate[waterlogged=true]
fill -154 62 23 -154 65 23 stone
# Waterlogged blocks at the top of the water
setblock -164 64 26 oak_stairs[waterlogged=true]
setblock -162 64 26 oak_slab[type=bottom,waterlogged=true]
setblock -160 64 26 oak_fence[waterlogged=true]
setblock -158 64 26 cherry_shelf[waterlogged=true]
setblock -156 64 26 white_wool_stairs[waterlogged=true]
setblock -154 64 26 oak_trapdoor[half=top,waterlogged=true]
# Plants that are always in water
setblock -164 62 29 kelp_plant
setblock -164 63 29 kelp_plant
setblock -164 64 29 kelp
setblock -162 62 29 seagrass
setblock -160 62 29 tall_seagrass[half=lower]
setblock -160 63 29 tall_seagrass[half=upper]
setblock -158 62 29 sea_pickle[pickles=4]
# Blocks on top of the water, and in place of its top
setblock -164 65 32 lily_pad
setblock -162 65 32 stone
setblock -160 65 32 oak_slab[type=bottom]
setblock -158 64 32 ice

# Strips of each biome, with what its colours are used for: grass, leaves, water, sugar cane, and
# vines. The first strip is made, then copied for the others.
fill -200 62 44 -197 62 55 dirt
fill -200 63 44 -197 63 55 grass_block
setblock -199 64 45 short_grass
setblock -198 64 45 fern
fill -199 64 47 -198 65 48 oak_leaves[persistent=true]
fill -199 63 50 -198 63 51 water
setblock -197 64 50 sugar_cane
setblock -199 64 53 stone
setblock -199 64 54 vine[north=true]
clone -200 62 44 -197 66 55 -196 62 44
clone -200 62 44 -193 66 55 -192 62 44
clone -200 62 44 -185 66 55 -184 62 44
clone -200 62 44 -169 66 55 -168 62 44
clone -200 62 44 -185 66 55 -136 62 44
fillbiome -200 60 44 -197 71 55 plains
fillbiome -196 60 44 -193 71 55 forest
fillbiome -192 60 44 -189 71 55 birch_forest
fillbiome -188 60 44 -185 71 55 dark_forest
fillbiome -184 60 44 -181 71 55 pale_garden
fillbiome -180 60 44 -177 71 55 swamp
fillbiome -176 60 44 -173 71 55 mangrove_swamp
fillbiome -172 60 44 -169 71 55 jungle
fillbiome -168 60 44 -165 71 55 sparse_jungle
fillbiome -164 60 44 -161 71 55 savanna
fillbiome -160 60 44 -157 71 55 desert
fillbiome -156 60 44 -153 71 55 badlands
fillbiome -152 60 44 -149 71 55 taiga
fillbiome -148 60 44 -145 71 55 snowy_plains
fillbiome -144 60 44 -141 71 55 cherry_grove
fillbiome -140 60 44 -137 71 55 meadow
fillbiome -136 60 44 -133 71 55 mushroom_fields
fillbiome -132 60 44 -129 71 55 warm_ocean
fillbiome -128 60 44 -125 71 55 cold_ocean
fillbiome -124 60 44 -121 71 55 frozen_ocean

# Rooms open to the south, so that only a little daylight gets in. Each but the first has a light
# near its opening.
fill -200 63 62 -194 68 68 stone hollow
fill -199 64 68 -195 67 68 air
clone -200 63 62 -194 68 68 -191 63 62
clone -200 63 62 -185 68 68 -182 63 62
clone -200 63 62 -194 68 68 -164 63 62
setblock -188 64 67 torch
setblock -179 64 67 soul_torch
setblock -170 64 67 lantern
setblock -161 64 67 glowstone

# Ground with caves that daylight runs out in, which are drawn dark: a shaft down to a tunnel going
# east, a cave going west from the side of the ground, and a room under tinted glass, which stops
# daylight, with a light inside
fill -150 56 71 -115 63 78 stone
fill -148 58 74 -148 63 74 air
fill -147 58 74 -120 59 74 air
fill -135 58 72 -115 59 72 air
fill -128 59 76 -124 62 77 air
fill -128 63 76 -124 63 77 tinted_glass
setblock -126 59 76 glowstone

# A platform floating 30 blocks above the ground, which is too wide for daylight to spread under the
# middle of, so the ground there is drawn dark
fill -208 63 84 -152 63 140 stone
fill -200 93 92 -160 93 132 stone

# Named banners, standing and on a wall, each with an unnamed one beside it, then one with a name
# that's only spaces, and one with a name too long to send whole
fill -146 63 4 -120 63 20 stone
setblock -144 64 6 red_banner[rotation=0]{CustomName:"Home"}
setblock -142 64 6 red_banner[rotation=0]
fill -140 64 4 -136 66 4 stone
setblock -139 65 5 light_blue_wall_banner[facing=south]{CustomName:"Shop"}
setblock -137 65 5 light_blue_wall_banner[facing=south]
setblock -134 64 6 white_banner[rotation=0]{CustomName:"   "}
setblock -132 64 6 yellow_banner[rotation=4]{CustomName:"A banner with a name that's far too long to send whole"}
# A named banner in a tunnel sealed under the ground, so only a cave map shows it, and one sealed in
# stone, which no map shows
fill -130 59 8 -122 62 16 stone
fill -129 60 12 -123 61 12 air
setblock -126 60 12 lime_banner[rotation=0]{CustomName:"Cave"}
fill -128 64 16 -124 66 20 stone
setblock -126 65 18 black_banner[rotation=0]{CustomName:"Hidden"}
# A named banner in a room in the Nether, and one on a pillar in the End
execute in minecraft:the_nether run fill -2 99 -2 2 103 2 netherrack hollow
execute in minecraft:the_nether run fill -1 100 -1 1 102 1 air
execute in minecraft:the_nether run setblock 0 100 0 purple_banner[rotation=0]{CustomName:"Nether"}
execute in minecraft:the_end run fill 30 40 30 30 74 30 end_stone
execute in minecraft:the_end run setblock 30 75 30 magenta_banner[rotation=0]{CustomName:"End"}
# Ground for the areas in layers.json, with a hill and a pond for them to cover
fill -208 62 148 -113 62 207 stone
fill -208 63 148 -113 63 207 grass_block
fill -196 64 164 -172 64 188 stone
fill -192 65 168 -176 65 184 stone
fill -188 66 172 -180 66 180 stone
fill -150 63 190 -140 63 200 water
