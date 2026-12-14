import com.mojang.serialization.*;
import java.awt.image.BufferedImage;
import java.io.*; import java.nio.*; import java.nio.file.*; import java.util.*; import java.util.zip.*;
import javax.imageio.ImageIO;
import net.minecraft.core.*; import net.minecraft.core.registries.BuiltInRegistries; import net.minecraft.nbt.*;
import net.minecraft.world.level.*; import net.minecraft.world.level.block.*; import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.*; import net.minecraft.world.level.chunk.storage.*; import net.minecraft.world.level.material.Fluids;

public class Measure {
    static final int H = 384, MIN = -64;
    static Map<BlockState, List<Export.Quad>> pack;
    static byte[] deflate(byte[] b) throws IOException { var o = new ByteArrayOutputStream(); var d = new DeflaterOutputStream(o, new Deflater(6)); d.write(b); d.close(); return o.toByteArray(); }
    static int at(int x, int y, int z) { return (y * 512 + z) * 512 + x; }
    static String path(BlockState s) { return BuiltInRegistries.BLOCK.getKey(s.getBlock()).getPath(); }
    static void varint(ByteArrayOutputStream o, int v) { while (v > 127) { o.write(v & 127 | 128); v >>>= 7; } o.write(v); }

    // Water and lava as plain cubes, as they aren't in the pack
    static List<Export.Quad> quads(BlockState s) {
        if (!s.is(Blocks.WATER) && !s.is(Blocks.LAVA)) return pack.get(s);
        List<Export.Quad> out = new ArrayList<>();
        String t = s.is(Blocks.WATER) ? "minecraft:block/water_still@block" : "minecraft:block/lava_still@block";
        float[][] c = {{0,0,0,1,0,0,1,0,1,0,0,1},{0,1,0,0,1,1,1,1,1,1,1,0},{1,1,0,1,0,0,0,0,0,0,1,0},{0,1,1,0,0,1,1,0,1,1,1,1},{0,1,0,0,0,0,0,0,1,0,1,1},{1,1,1,1,0,1,1,0,0,1,1,0}};
        for (int i = 0; i < 6; i++) out.add(new Export.Quad(t, c[i], new float[] {0,0,0,1,1,1,1,0}, s.is(Blocks.WATER) ? 0 : -1, i));
        return out;
    }

    public static void main(String[] a) throws Exception {
        pack = Export.load(a[0]);
        Path dir = Path.of(a[1]), outDir = Path.of(a[2]); Files.createDirectories(outDir);
        var codec = PalettedContainer.codecRW(BlockState.CODEC, Strategy.createForBlockStates(Block.BLOCK_STATE_REGISTRY), Blocks.AIR.defaultBlockState());
        var store = new RegionFileStorage(new RegionStorageInfo("x", Level.OVERWORLD, "chunk"), dir, false);

        Map<String, Integer> quadIds = new LinkedHashMap<>(); List<Export.Quad> quadList = new ArrayList<>();
        Map<String, Integer> texIds = new LinkedHashMap<>(); Map<BlockState, int[]> stateQuads = new HashMap<>();
        Map<BlockState, Integer> stateIds = new LinkedHashMap<>();
        StringBuilder meta = new StringBuilder("{\"regions\":[");

        for (String r : a[3].split(" ")) {
            int rx = Integer.parseInt(r.split(",")[0]), rz = Integer.parseInt(r.split(",")[1]);
            BlockState[] palette = new BlockState[Block.BLOCK_STATE_REGISTRY.size()];
            char[] w = new char[512 * 512 * H]; int chunks = 0; long t0 = System.nanoTime();
            for (int cx = 0; cx < 32; cx++) for (int cz = 0; cz < 32; cz++) {
                CompoundTag t = store.read(new ChunkPos(rx * 32 + cx, rz * 32 + cz));
                if (t == null || !t.getStringOr("status", t.getStringOr("Status", "")).equals("minecraft:full")) continue;
                chunks++;
                for (Tag st : t.getListOrEmpty("sections")) {
                    var sec = (CompoundTag) st; int sy = sec.getByteOr("Y", (byte) -99);
                    if (sy < -4 || sy >= 20 || sec.get("block_states") == null) continue;
                    var c = codec.parse(NbtOps.INSTANCE, sec.get("block_states")).getOrThrow();
                    for (int y = 0; y < 16; y++) for (int z = 0; z < 16; z++) for (int x = 0; x < 16; x++) {
                        BlockState s = c.get(x, y, z); int id = Block.BLOCK_STATE_REGISTRY.getId(s); palette[id] = s;
                        w[at(cx * 16 + x, (sy + 4) * 16 + y, cz * 16 + z)] = (char) id;
                    }
                }
            }
            double load = (System.nanoTime() - t0) / 1e9; t0 = System.nanoTime();
            int n = palette.length; boolean[] solid = new boolean[n];
            for (int i = 0; i < n; i++) if (palette[i] != null) solid[i] = palette[i].isSolidRender();

            // Light from the sky: straight down through anything see-through, then spreading and fading
            byte[] light = new byte[w.length]; int[] q = new int[w.length / 4]; int head = 0, tail = 0;
            for (int x = 0; x < 512; x++) for (int z = 0; z < 512; z++) for (int y = H - 1; y >= 0 && !solid[w[at(x, y, z)]]; y--) light[at(x, y, z)] = 15;
            var queue = new ArrayDeque<Integer>(); int[] step = {1, -1, 512, -512, 512 * 512, -512 * 512};
            for (int i = 0; i < w.length; i++) if (light[i] == 15) for (int k = 0; k < 4; k++) { int j = i + step[k]; if (j >= 0 && j < w.length && light[j] == 0 && !solid[w[j]]) { queue.add(i); break; } }
            while (!queue.isEmpty()) { int i = queue.poll(); if (light[i] <= 1) continue; int x = i & 511, z = i >> 9 & 511;
                for (int k = 0; k < 6; k++) { if (k == 0 && x == 511 || k == 1 && x == 0 || k == 2 && z == 511 || k == 3 && z == 0) continue; int j = i + step[k];
                    if (j >= 0 && j < w.length && !solid[w[j]] && light[j] < light[i] - 1) { light[j] = (byte) (light[i] - 1); queue.add(j); } } }

            int[] dirs = {-512 * 512, 512 * 512, -512, 512, -1, 1};  // in the order of Direction
            var pos = new ByteArrayOutputStream(); var ids = new ByteArrayOutputStream(); var masks = new ByteArrayOutputStream(); var lights = new ByteArrayOutputStream();
            var mesh = new ByteArrayOutputStream(); var faces = ByteBuffer.allocate(400_000_000).order(ByteOrder.LITTLE_ENDIAN);
            int last = 0, visible = 0, nf = 0;
            for (int cx = 0; cx < 32; cx++) for (int cz = 0; cz < 32; cz++) for (int y = 0; y < H; y++) for (int z = cz * 16; z < cz * 16 + 16; z++) for (int x = cx * 16; x < cx * 16 + 16; x++) {
                int i = at(x, y, z); BlockState s = palette[w[i]]; if (s == null || s.isAir()) continue;
                int mask = 0, l = light[i];
                for (int k = 0; k < 6; k++) {
                    if (k == 5 && x == 511 || k == 4 && x == 0 || k == 3 && z == 511 || k == 2 && z == 0) continue;
                    int j = i + dirs[k]; if (j < 0 || j >= w.length) continue;
                    if (solid[w[j]] || light[j] == 0) continue;
                    BlockState o = palette[w[j]]; if (o != null && s.skipRendering(o, Direction.values()[k])) continue;
                    mask |= 1 << k; l = Math.max(l, light[j]);
                }
                if (mask == 0 || l == 0) continue;
                var qs = quads(s); if (qs == null || qs.isEmpty()) continue;
                visible++;
                int sid = stateIds.computeIfAbsent(s, k -> stateIds.size());
                int p = (cx * 32 + cz) * 16 * 16 * H + (y * 16 + (z & 15)) * 16 + (x & 15);
                varint(pos, p - last); last = p; varint(ids, sid); masks.write(mask); lights.write(l);
                int[] qi = stateQuads.get(s);
                if (qi == null) { qi = new int[qs.size()]; int m = 0;
                    for (var qd : qs) { String key = qd.texture() + Arrays.toString(qd.pos()) + Arrays.toString(qd.uv()) + qd.tint() + path(s).contains("leaves");
                        Integer id = quadIds.get(key); if (id == null) { id = quadList.size(); quadIds.put(key, id); quadList.add(qd); texIds.computeIfAbsent(qd.texture(), k -> texIds.size()); tints.add(tint(s, qd)); }
                        qi[m++] = id | qd.cull() << 24; }
                    stateQuads.put(s, qi); }
                for (int v : qi) { int cull = v >>> 24; if (cull < 6 && (mask >> cull & 1) == 0) continue; nf++;
                    faces.putInt(x | z << 9 | y << 18).putInt(v & 0xFFFFFF | l << 20);
                    // Two triangles with full corners, which is roughly what a stored 3D model holds
                    var qd = quadList.get(v & 0xFFFFFF); var bb = ByteBuffer.allocate(6 * 20 + 6);
                    for (int c : new int[] {0, 1, 2, 0, 2, 3}) bb.putFloat((x & 31) + qd.pos()[c*3]).putFloat(y + qd.pos()[c*3+1]).putFloat((z & 31) + qd.pos()[c*3+2]).putFloat(qd.uv()[c*2]).putFloat(qd.uv()[c*2+1]);
                    bb.putShort((short) (int) texIds.get(qd.texture())).put((byte) l).put((byte) 0).putShort((short) 0); mesh.writeBytes(bb.array());
                }
            }
            double build = (System.nanoTime() - t0) / 1e9;
            var full = new ByteArrayOutputStream(); for (char c : w) { full.write(c); full.write(c >> 8); }
            byte[] blob; { var o = new ByteArrayOutputStream(); var d = new DataOutputStream(o); for (var b : List.of(pos, ids, masks, lights)) d.writeInt(b.size()); for (var b : List.of(pos, ids, masks, lights)) d.write(b.toByteArray()); blob = deflate(o.toByteArray()); }
            Files.write(outDir.resolve(r + ".blocks"), blob);
            System.out.printf("region %s: chunks %d, region file %.2f MB, all blocks %.2f MB, visible blocks %d -> %.2f MB, faces %d, 3D model %.2f MB gz (%.0f raw), load %.1fs, build %.1fs%n", r, chunks,
                Files.size(dir.resolve("r." + rx + "." + rz + ".mca")) / 1e6, deflate(full.toByteArray()).length / 1e6, visible, blob.length / 1e6, nf, deflate(mesh.toByteArray()).length / 1e6, mesh.size() / 1e6, load, build);
            meta.append(meta.charAt(meta.length() - 1) == '[' ? "" : ",").append("{\"name\":\"" + r + "\",\"x\":" + rx + ",\"z\":" + rz + ",\"faces\":" + nf + ",\"visible\":" + visible + "}");
            Far.measure(faces, nf, quadList, tints);
            if (a.length > 4 && (a[4].equals("all") || a[4].equals(r))) Images.measure(faces, nf, quadList, tints, outDir);
        }
        // The tables the browser needs: every quad, every state's quads, and the textures
        var qb = ByteBuffer.allocate(quadList.size() * 96).order(ByteOrder.LITTLE_ENDIAN);
        for (int i = 0; i < quadList.size(); i++) { var qd = quadList.get(i); for (int v = 0; v < 4; v++) qb.putFloat(qd.pos()[v*3]).putFloat(qd.pos()[v*3+1]).putFloat(qd.pos()[v*3+2]).putFloat(qd.uv()[v*2]).putFloat(qd.uv()[v*2+1]).putFloat(v == 0 ? texIds.get(qd.texture()) : v == 1 ? tints.get(i) : 0); }
        Files.write(outDir.resolve("quads.bin"), qb.array());
        var sb = new ByteArrayOutputStream(); var sd = ByteBuffer.allocate(50_000_000).order(ByteOrder.LITTLE_ENDIAN);
        for (var s : stateIds.keySet()) { int[] qi = stateQuads.get(s); sd.putInt(qi.length); for (int v : qi) sd.putInt(v); }
        Files.write(outDir.resolve("states.bin"), Arrays.copyOf(sd.array(), sd.position()));
        var tb = ByteBuffer.allocate(texIds.size() * 1024); for (String t : texIds.keySet()) { var im = Images.tex(t); for (int p : im) tb.put((byte) (p >> 16)).put((byte) (p >> 8)).put((byte) p).put((byte) (p >>> 24)); }
        Files.write(outDir.resolve("textures.bin"), tb.array());
        meta.append("],\"quads\":" + quadList.size() + ",\"states\":" + stateIds.size() + ",\"textures\":" + texIds.size() + "}");
        Files.writeString(outDir.resolve("meta.json"), meta); System.out.println("quads " + quadList.size() + " states " + stateIds.size() + " textures " + texIds.size());
        System.exit(0);
    }
    static final List<Integer> tints = new ArrayList<>();
    static int tint(BlockState s, Export.Quad q) { if (!q.texture().endsWith("@block") || q.tint() < 0) return 0xFFFFFF; String p = path(s); return p.equals("water") ? 0x3F76E4 : p.contains("leaves") || p.equals("vine") ? 0x59AE30 : p.contains("redstone") ? 0xAA0000 : 0x91BD59; }
}
