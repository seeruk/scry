import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.vertex.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import net.minecraft.SharedConstants;
import net.minecraft.client.color.block.BlockColors;
import net.minecraft.client.model.Model;
import net.minecraft.client.model.geom.*;
import net.minecraft.client.renderer.*;
import net.minecraft.client.renderer.block.*;
import net.minecraft.client.renderer.block.dispatch.*;
import net.minecraft.client.renderer.block.model.*;
import net.minecraft.client.renderer.rendertype.RenderType;
import net.minecraft.client.renderer.texture.*;
import net.minecraft.client.resources.model.*;
import net.minecraft.client.resources.model.geometry.BakedQuad;
import net.minecraft.client.resources.model.sprite.*;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.packs.*;
import net.minecraft.server.packs.repository.PackSource;
import net.minecraft.server.packs.resources.*;
import net.minecraft.util.RandomSource;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;

public class Export {
    record Quad(String texture, float[] pos, float[] uv, int tint, int cull) {
        Quad(String t, float[] p, float[] u, int c) { this(t, p, u, c, 6); }
    }
    static Path root; static List<Path> extra = List.of();
    static Path find(String rel) { for (int i = extra.size() - 1; i >= 0; i--) if (Files.exists(extra.get(i).resolve(rel))) return extra.get(i).resolve(rel); return root.resolve(rel); }
    static final Map<String, TextureAtlasSprite> SPRITES = new ConcurrentHashMap<>();
    static final Map<String, Integer> UNHANDLED = new TreeMap<>();
    static final Set<String> MISSING_TEX = new TreeSet<>();

    static TextureAtlasSprite sprite(Identifier atlas, Identifier id, String path) {
        return SPRITES.computeIfAbsent(atlas + "|" + id, k -> {
            try {
                Path f = find("assets/" + id.getNamespace() + "/textures/" + path + ".png");
                NativeImage img;
                if (Files.exists(f)) img = NativeImage.read(Files.readAllBytes(f));
                else { MISSING_TEX.add(atlas + " " + id); img = new NativeImage(16, 16, true); }
                int w = img.getWidth(), h = img.getHeight();
                if (Files.exists(Path.of(f + ".mcmeta")) && h > w && h % w == 0 && path.startsWith("block/")) h = w;
                var c = new SpriteContents(id, new net.minecraft.client.resources.metadata.animation.FrameSize(w, h), img);
                var ctor = TextureAtlasSprite.class.getDeclaredConstructors()[0];
                ctor.setAccessible(true);
                return (TextureAtlasSprite) ctor.newInstance(atlas, c, w, h, 0, 0, 0);
            } catch (Exception e) { throw new RuntimeException(e); }
        });
    }

    static Object call(Class<?> c, String name, Object... args) throws Exception {
        for (Method m : c.getDeclaredMethods()) if (m.getName().equals(name) && m.getParameterCount() == args.length) {
            m.setAccessible(true);
            return m.invoke(null, args);
        }
        throw new NoSuchMethodException(name);
    }

    // Records the quads the game draws, in place of a GPU buffer
    static class Recorder implements VertexConsumer {
        final List<Quad> out; String texture; int tint;
        float[] pos = new float[12], uv = new float[8]; int n = 0;
        Recorder(List<Quad> out, String texture, int tint) { this.out = out; this.texture = texture; this.tint = tint; }
        public VertexConsumer addVertex(float x, float y, float z) {
            if (n == 4) flush();
            pos[n*3] = x; pos[n*3+1] = y; pos[n*3+2] = z; n++; return this;
        }
        public VertexConsumer setUv(float u, float v) { uv[(n-1)*2] = u; uv[(n-1)*2+1] = v; return this; }
        void flush() { if (n == 4) out.add(new Quad(texture, pos, uv, tint)); pos = new float[12]; uv = new float[8]; n = 0; }
        public VertexConsumer setColor(int r, int g, int b, int a) { return this; }
        public VertexConsumer setColor(int c) { return this; }
        public VertexConsumer setUv1(int u, int v) { return this; }
        public VertexConsumer setUv2(int u, int v) { return this; }
        public VertexConsumer setUv3(float u, float v) { return this; }
        public VertexConsumer setNormal(float x, float y, float z) { return this; }
        public VertexConsumer setLineWidth(float w) { return this; }
    }

    static String textureOf(RenderType t) {
        var m = java.util.regex.Pattern.compile("minecraft:(textures/[a-z0-9_/]+\\.png)").matcher(String.valueOf(t));
        return m.find() ? m.group(1) : String.valueOf(t);
    }

    static SubmitNodeCollector collector(List<Quad> out) {
        return (SubmitNodeCollector) Proxy.newProxyInstance(Export.class.getClassLoader(),
            new Class<?>[] {SubmitNodeCollector.class}, (p, m, a) -> {
                if (m.getName().equals("order")) return p;
                if (m.isDefault()) return InvocationHandler.invokeDefault(p, m, a);
                switch (m.getName()) {
                    case "submitModel" -> {
                        Model model = (Model) a[0];
                        model.resetPose();
                        model.setupAnim(a[1]);
                        UvMapping uv = (UvMapping) a[7];
                        String tex = uv instanceof TextureAtlasSprite s ? s.contents().name().toString() + "@" + s.atlasLocation() : textureOf((RenderType) a[3]);
                        var r = new Recorder(out, tex, (int) a[6]);
                        model.renderToBuffer((PoseStack) a[2], r, 0, 0, -1);
                        r.flush();
                    }
                    case "submitBlockModel" -> {
                        var pose = ((PoseStack) a[0]).last();
                        for (var part : (List<BlockStateModelPart>) a[2]) addPart(out, part, pose);
                    }
                    case "submitCustomGeometry" -> {
                        var r = new Recorder(out, textureOf((RenderType) a[1]), -1);
                        ((SubmitNodeCollector.CustomGeometryRenderer) a[2]).render(((PoseStack) a[0]).last(), r);
                        r.flush();
                    }
                    default -> UNHANDLED.merge(m.getName(), 1, Integer::sum);
                }
                return null;
            });
    }

    static void addPart(List<Quad> out, BlockStateModelPart part, PoseStack.Pose pose) {
        for (int i = 0; i <= 6; i++) for (BakedQuad q : part.getQuads(i == 6 ? null : Direction.values()[i])) {
            float[] pos = new float[12], uv = new float[8];
            for (int v = 0; v < 4; v++) {
                var p = pose.pose().transformPosition(q.position(v), new org.joml.Vector3f());
                pos[v*3] = p.x; pos[v*3+1] = p.y; pos[v*3+2] = p.z;
                long l = q.packedUV(v);
                uv[v*2] = net.minecraft.client.model.geom.builders.UVPair.unpackU(l); uv[v*2+1] = net.minecraft.client.model.geom.builders.UVPair.unpackV(l);
            }
            out.add(new Quad(q.materialInfo().sprite().contents().name().toString() + "@block", pos, uv, q.materialInfo().tintIndex(), i));
        }
    }

    public static void main(String[] args) throws Exception {
        var pack = load(args[0]);
        Draw.sheet(pack, root, Path.of(args[1]));
        System.exit(0);
    }

    static Map<BlockState, List<Quad>> load(String assets) throws Exception {
        long start = System.nanoTime();
        root = Path.of(assets);
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        Executor ex = Runnable::run;
        var info = new PackLocationInfo("client", Component.literal("client"), PackSource.BUILT_IN, Optional.empty());
        var rm = new MultiPackResourceManager(PackType.CLIENT_RESOURCES, java.util.stream.Stream.concat(java.util.stream.Stream.of(root), extra.stream()).<PackResources>map(x -> new PathPackResources(info, x)).toList());

        // Every sheet the game stitches keeps its sprites under its own folder, so try those in turn
        SpriteGetter sprites = id -> {
            String t = id.texture().getPath(), atlas = id.atlasLocation().getPath();
            for (String p : List.of(t, "entity/" + t, atlas.replaceAll(".*/atlas/(.*)\\.png", "entity/$1/") + t))
                if (Files.exists(root.resolve("assets/minecraft/textures/" + p + ".png"))) return sprite(id.atlasLocation(), id.texture(), p);
            return sprite(id.atlasLocation(), id.texture(), t);
        };
        Identifier blocks = TextureAtlas.LOCATION_BLOCKS;
        Map<Identifier, TextureAtlasSprite> regions = new HashMap<>();
        for (String dir : List.of("block", "entity")) try (var s = Files.walk(root.resolve("assets/minecraft/textures/" + dir))) {
            for (Path f : (Iterable<Path>) s.filter(x -> x.toString().endsWith(".png"))::iterator) {
                String n = root.resolve("assets/minecraft/textures").relativize(f).toString().replace(".png", "");
                var id = Identifier.withDefaultNamespace(n);
                if (dir.equals("block")) regions.put(id, sprite(blocks, id, n));
            }
        }
        for (Path x : extra) try (var ns = Files.list(x.resolve("assets"))) { for (Path n : ns.toList()) { Path td = n.resolve("textures/block"); if (Files.isDirectory(td)) try (var s = Files.walk(td)) {
            for (Path f : s.filter(y -> y.toString().endsWith(".png")).toList()) { String nm = n.resolve("textures").relativize(f).toString().replace(".png", ""); var id = Identifier.fromNamespaceAndPath(n.getFileName().toString(), nm); regions.put(id, sprite(blocks, id, nm)); } } } }
        var missing = sprite(blocks, Identifier.withDefaultNamespace("missingno"), "missingno");
        var prep = new SpriteLoader.Preparations(16, 16, 0, missing, regions, CompletableFuture.completedFuture(null));
        var baker = new MaterialBaker(prep, prep);

        var unbaked = ((CompletableFuture<?>) call(ModelManager.class, "loadBlockModels", rm, ex)).join();
        var states = BlockStateModelLoader.loadBlockStates(rm, ex).join();
        var infos = new ClientItemInfoLoader.LoadedClientInfos(Map.of());
        Object resolved = call(ModelManager.class, "discoverModelDependencies", unbaked, states, infos);
        Method mModels = resolved.getClass().getDeclaredMethod("models"), mMissing = resolved.getClass().getDeclaredMethod("missing");
        mModels.setAccessible(true); mMissing.setAccessible(true);
        var entityModels = EntityModelSet.vanilla();
        var bakery = new ModelBakery(entityModels, sprites, null, states.models(), Map.of(),
            (Map<Identifier, ResolvedModel>) mModels.invoke(resolved), (ResolvedModel) mMissing.invoke(resolved));
        var baked = bakery.bakeModels(baker, ex).join();
        System.out.println("ordinary models baked: " + baked.blockStateModels().size() + " states");

        var builtIn = BuiltInBlockModels.createBlockModels(BlockColors.createDefault());
        var special = new LoadedBlockModels(builtIn, entityModels, sprites, null)
            .bake(baked::getBlockStateModel, baked.missingModels().block(), ex).join();
        System.out.println("built-in models baked: " + special.size() + " states");

        Map<BlockState, List<Quad>> pack = new LinkedHashMap<>();
        Map<String, Integer> bySource = new TreeMap<>();
        Set<String> empty = new TreeSet<>(), specialBlocks = new TreeSet<>(), failed = new TreeSet<>();
        for (Block b : BuiltInRegistries.BLOCK) for (BlockState st : b.getStateDefinition().getPossibleStates()) {
            String name = BuiltInRegistries.BLOCK.getKey(b).getPath();
            List<Quad> quads = new ArrayList<>();
            var parts = new ArrayList<BlockStateModelPart>();
            baked.getBlockStateModel(st).collectParts(RandomSource.create(42), parts);
            for (var part : parts) addPart(quads, part, new PoseStack().last());
            String source = "ordinary";
            if (quads.isEmpty() && special.containsKey(st)) {
                try {
                    var rs = new BlockModelRenderState();
                    special.get(st).update(rs, st, BlockDisplayContext.create(), 42L);
                    rs.submit(new PoseStack(), collector(quads), 0, 0, 0);
                    source = "code-drawn"; if (!quads.isEmpty()) specialBlocks.add(name);
                } catch (Throwable t) { failed.add(name + ": " + t); source = "failed"; }
            }
            if (quads.isEmpty() && !source.equals("failed")) { source = "empty"; empty.add(name); }
            bySource.merge(source, 1, Integer::sum);
            pack.put(st, quads);
        }
        System.out.println("states by source: " + bySource);
        System.out.println("code-drawn blocks (" + specialBlocks.size() + "): " + specialBlocks);
        System.out.println("empty blocks (" + empty.size() + "): " + empty);
        System.out.println("failed (" + failed.size() + "): " + failed);
        System.out.println("calls not handled: " + UNHANDLED);
        System.out.println("textures not found: " + MISSING_TEX);
        System.out.println("seconds: " + (System.nanoTime() - start) / 1e9);
        return pack;
    }
}
