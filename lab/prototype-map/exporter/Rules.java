import java.io.*; import java.nio.file.*; import java.util.*; import java.util.zip.*;
import net.minecraft.*; import net.minecraft.core.*; import net.minecraft.nbt.*; import net.minecraft.server.Bootstrap; import net.minecraft.world.level.*; import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState; import net.minecraft.world.level.chunk.*; import net.minecraft.world.level.chunk.storage.*;
// Compares rules for what's kept: daylight, joined to the outside at any distance, and touching any air or fluid
public class Rules {
    static int H, MIN; static int at(int x, int y, int z) { return (y * 512 + z) * 512 + x; }
    public static void main(String[] a) throws Exception {
        SharedConstants.tryDetectVersion(); Bootstrap.bootStrap();
        int cut = Integer.parseInt(a[3]); MIN = Integer.parseInt(a[4]); H = Integer.parseInt(a[5]);
        var codec = PalettedContainer.codecRW(BlockState.CODEC, Strategy.createForBlockStates(Block.BLOCK_STATE_REGISTRY), Blocks.AIR.defaultBlockState());
        var store = new RegionFileStorage(new RegionStorageInfo("x", Level.OVERWORLD, "chunk"), Path.of(a[0]), false);
        for (String r : a[1].split(" ")) { int rx = Integer.parseInt(r.split(",")[0]), rz = Integer.parseInt(r.split(",")[1]); char[] w = new char[512 * 512 * H]; boolean[] has = new boolean[1024]; int chunks = 0, n = Block.BLOCK_STATE_REGISTRY.size();
            for (int c = 0; c < 1024; c++) { int cx = c & 31, cz = c >> 5; CompoundTag t = store.read(new ChunkPos(rx * 32 + cx, rz * 32 + cz)); if (t == null || !t.getStringOr("status", t.getStringOr("Status", "")).equals("minecraft:full")) continue; has[c] = true; chunks++;
                for (Tag st : t.getListOrEmpty("sections")) { var sec = (CompoundTag) st; int sy = sec.getByteOr("Y", (byte) -99) * 16 - MIN; if (sy < 0 || sy >= H || sec.get("block_states") == null) continue; var pc = codec.parse(NbtOps.INSTANCE, sec.get("block_states")).getOrThrow();
                    for (int y = 0; y < 16; y++) if (sy + y + MIN < cut) for (int z = 0; z < 16; z++) for (int x = 0; x < 16; x++) w[at(cx * 16 + x, sy + y, cz * 16 + z)] = (char) Block.BLOCK_STATE_REGISTRY.getId(pc.get(x, y, z)); } }
            boolean[] solid = new boolean[n], air = new boolean[n], ore = new boolean[n], box = new boolean[n]; for (int i = 0; i < n; i++) { var s = Block.BLOCK_STATE_REGISTRY.byId(i); solid[i] = s.isSolidRender(); air[i] = s.isAir(); String p = s.toString(); ore[i] = p.contains("_ore") || p.contains("ancient_debris"); }
            int top = Math.min(H, cut - MIN); int[] step = {-512 * 512, 512 * 512, -512, 512, -1, 1};
            for (String rule : List.of("daylight", "joined", "exposed")) { long t0 = System.nanoTime(); byte[] l = new byte[w.length];
                if (rule.equals("exposed")) { for (int i = 0; i < w.length; i++) if (!solid[w[i]]) l[i] = 1; }
                else { int fade = rule.equals("daylight") ? 1 : 0; int[] q = new int[w.length]; int qh = 0, qt = 0;
                    for (int x = 0; x < 512; x++) for (int z = 0; z < 512; z++) if (has[(x >> 4) | (z >> 4) << 5]) for (int y = top - 1; y >= 0 && !solid[w[at(x, y, z)]]; y--) { l[at(x, y, z)] = 15; q[qt++] = at(x, y, z); }
                    while (qh < qt) { int i = q[qh++]; if (fade == 1 && l[i] <= 1) continue; int x = i & 511, z = i >> 9 & 511; for (int k = 0; k < 6; k++) { if (k == 5 && x == 511 || k == 4 && x == 0 || k == 3 && z == 511 || k == 2 && z == 0) continue; int j = i + step[k]; if (j < 0 || j >= 512 * 512 * top || solid[w[j]] || l[j] != 0) continue; l[j] = (byte) (l[i] - fade); q[qt++] = j; } } }
                var pos = new ByteArrayOutputStream(); var ids = new ByteArrayOutputStream(); long kept = 0, ores = 0, faces = 0; int last = 0; Map<Integer, Integer> pal = new HashMap<>();
                for (int c = 0; c < 1024; c++) { if (!has[c]) continue; int cx = (c & 31) * 16, cz = (c >> 5) * 16; for (int y = 0; y < top; y++) for (int z = cz; z < cz + 16; z++) for (int x = cx; x < cx + 16; x++) { int i = at(x, y, z); if (air[w[i]]) continue; int mask = 0;
                    for (int k = 0; k < 6; k++) { if (k == 5 && x == 511 || k == 4 && x == 0 || k == 3 && z == 511 || k == 2 && z == 0) continue; int j = i + step[k]; if (j < 0 || j >= w.length || l[j] == 0 || w[j] == w[i] && !solid[w[i]]) continue; mask |= 1 << k; }
                    if (mask == 0) continue; kept++; faces += Integer.bitCount(mask); if (ore[w[i]]) ores++; int p = c * 256 * H + ((y * 16 + (z & 15)) * 16 + (x & 15)); Measure.varint(pos, p - last); last = p; Measure.varint(ids, pal.computeIfAbsent((int) w[i], k -> pal.size())); ids.write(mask); } }
                double s = (System.nanoTime() - t0) / 1e9, mb = (Measure.deflate(pos.toByteArray()).length + Measure.deflate(ids.toByteArray()).length) / 1e6 * 1024 / chunks;
                System.out.printf("%s %s (%d chunks): %.2f MB a full region, %d blocks, %d faces, %d ores shown, %.2f ms a chunk%n", r, rule, chunks, mb, kept * 1024 / chunks, faces * 1024 / chunks, ores * 1024 / chunks, s * 1000 / chunks); } }
        System.exit(0); } }
