package dev.seeruk.scry.connector.world;

import net.minecraft.SharedConstants;
import net.minecraft.core.Direction;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.JukeboxBlock;
import net.minecraft.world.level.block.LiquidBlock;
import net.minecraft.world.level.block.NoteBlock;
import net.minecraft.world.level.block.SlabBlock;
import net.minecraft.world.level.block.StairBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.Half;
import net.minecraft.world.level.block.state.properties.NoteBlockInstrument;
import net.minecraft.world.level.block.state.properties.SlabType;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;

public class ChunkSightTest {
    private static final int EVERY_SIDE = 0b111111;

    @BeforeAll
    static void startGame() {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
    }

    @Test
    void seesOnlyTheSurfaceOfTheGround() {
        final var visible = ground().visible();

        assertEquals(16 * 16, visible.size());
        for (final var block : visible) {
            assertEquals(10, block.y());
            assertEquals(sides(Direction.UP), block.sides());
        }
    }

    @Test
    void leavesOutSealedRooms() {
        final var grids = ground().fill(4, 4, 4, 8, 6, 8, Blocks.AIR).set(6, 4, 6, Blocks.DIAMOND_BLOCK);

        assertEquals(List.of(), of(grids.visible(), Blocks.DIAMOND_BLOCK));
    }

    @Test
    void seesSealedRoomsOnCaveMaps() {
        final var grids = ground().fill(4, 4, 4, 8, 6, 8, Blocks.AIR).set(6, 4, 6, Blocks.DIAMOND_BLOCK);

        final var diamond = of(grids.visible(MapKind.CAVE, Grids.HEIGHT.getMaxY()), Blocks.DIAMOND_BLOCK);
        assertEquals(1, diamond.size());
        assertEquals(EVERY_SIDE & ~sides(Direction.DOWN), diamond.getFirst().sides());
    }

    @Test
    void leavesOutBlocksThatTouchNoAirOnCaveMaps() {
        final var visible = ground().visible(MapKind.CAVE, Grids.HEIGHT.getMaxY());

        assertEquals(16 * 16, visible.size());
        for (final var block : visible) {
            assertEquals(10, block.y());
        }
    }

    @Test
    void leavesOutEverythingAboveTheCut() {
        for (final var kind : MapKind.values()) {
            final var visible = ground().visible(kind, 5);

            assertEquals(16 * 16, visible.size(), () -> "On a " + kind + " map");
            for (final var block : visible) {
                assertEquals(5, block.y());
                assertEquals(sides(Direction.UP), block.sides());
            }
        }
    }

    @Test
    void leavesOutRoomsUnderBlocksThatStopLight() {
        final var roofs = List.of(
            Blocks.OAK_SLAB.defaultBlockState(),
            Blocks.OAK_SLAB.defaultBlockState().setValue(SlabBlock.TYPE, SlabType.TOP),
            Blocks.OAK_STAIRS.defaultBlockState(),
            Blocks.FARMLAND.defaultBlockState(),
            Blocks.DIRT_PATH.defaultBlockState(),
            Blocks.TINTED_GLASS.defaultBlockState()
        );
        for (final var roof : roofs) {
            assertEquals(List.of(), of(room(roof).visible(), Blocks.DIAMOND_BLOCK), () -> "Seen through " + roof);
        }
    }

    @Test
    void leavesOutLightUnderBlocksThatStopIt() {
        final var topSlab = Blocks.OAK_SLAB.defaultBlockState().setValue(SlabBlock.TYPE, SlabType.TOP);
        final var topStairs = Blocks.OAK_STAIRS.defaultBlockState().setValue(StairBlock.HALF, Half.TOP);
        final var roofs = Map.of(
            "top slabs", room(topSlab),
            "upside-down stairs", room(topStairs),
            "a mix of slabs", room(topSlab).fill(4, 10, 4, 5, 10, 8, Blocks.OAK_SLAB)
        );
        roofs.forEach((name, room) -> {
            final var grid = room.set(6, 8, 6, Blocks.GLOWSTONE).litAndSeen();
            final var visible = ChunkSight.blocks(grid, Grids.CHUNK, MapKind.SURFACE);
            for (final var light : ChunkSight.light(grid, Grids.CHUNK, visible)) {
                assertEquals(0, light & 15, () -> "Lit through " + name);
            }
        });
    }

    @Test
    void leavesOutRoomsUnderAMixOfSlabs() {
        // The slabs only cover the faces between them when they're put together
        final var top = Blocks.OAK_SLAB.defaultBlockState().setValue(SlabBlock.TYPE, SlabType.TOP);
        final var grids = room(Blocks.OAK_SLAB.defaultBlockState()).fill(4, 10, 4, 5, 10, 8, top);

        assertEquals(List.of(), of(grids.visible(), Blocks.DIAMOND_BLOCK));
    }

    @Test
    void leavesOutBlocksCoveredByTheOneAbove() {
        for (final var cover : List.of(Blocks.OAK_SLAB, Blocks.MOSS_CARPET, Blocks.REPEATER)) {
            final var grids = ground().set(6, 10, 6, cover).set(6, 9, 6, Blocks.DIAMOND_BLOCK);

            assertEquals(List.of(), of(grids.visible(), Blocks.DIAMOND_BLOCK), () -> "Seen under " + cover);
        }
    }

    @Test
    void leavesOutWhatStatesSayIsHidden() {
        final var noteBlock = Blocks.NOTE_BLOCK.defaultBlockState();
        final var jukebox = Blocks.JUKEBOX.defaultBlockState();
        final var visible = new Grids()
            .set(4, 10, 4, noteBlock.setValue(NoteBlock.INSTRUMENT, NoteBlockInstrument.BELL))
            .set(8, 10, 8, jukebox.setValue(JukeboxBlock.HAS_RECORD, true))
            .visible();

        assertEquals(List.of(noteBlock, jukebox), visible.stream().map(VisibleBlock::state).toList());
    }

    @Test
    void sendsDarknessWhereWhatCanBeSeenEnds() {
        // A tunnel going east from a shaft, with daylight fading by one for each block along it
        final var darkness = of(tunnel().visible(), Blocks.VOID_AIR);

        assertEquals(List.of(15, 15), darkness.stream().map(VisibleBlock::x).toList());
        for (final var block : darkness) {
            assertEquals(sides(Direction.WEST), block.sides());
        }
    }

    @Test
    void sendsDarknessBehindWhatCanBeSeenIntoButNotThrough() {
        // Tinted glass stops daylight and sight, so the tunnel past it is hidden, though the glass
        // can be seen into
        final var grids = tunnel().fill(10, 2, 0, 10, 3, 0, Blocks.TINTED_GLASS);

        final var past = of(grids.visible(), Blocks.VOID_AIR).stream().filter(block -> block.x() > 10).toList();
        assertEquals(List.of(2, 3), past.stream().map(VisibleBlock::y).toList());
        for (final var block : past) {
            assertEquals(11, block.x());
            assertEquals(sides(Direction.WEST), block.sides());
        }
    }

    @Test
    void seesSidesBehindWhatCanBeSeenInto() {
        // The tunnel's floor steps up where daylight stops, with grass on the step, so the step's
        // top can only be seen through the grass
        final var grids = tunnel().fill(0, 1, 0, 14, 1, 0, Blocks.AIR).set(15, 2, 0, Blocks.SHORT_GRASS);

        final var step = grids.visible().stream().filter(block -> block.x() == 15 && block.y() == 1).toList();
        assertEquals(sides(Direction.UP) | sides(Direction.WEST), step.getFirst().sides());
    }

    @Test
    void seesBlocksOverLavaButNotUnderIt() {
        // A pool of lava three deep, with a block over its west side at 3, 10, 6, so the one beside
        // the lava's surface can only be seen over it
        final var grids = ground().fill(4, 8, 4, 8, 10, 8, Blocks.LAVA).set(3, 11, 6, Blocks.STONE);

        final var beside = grids.visible().stream().filter(block -> block.x() == 3 && block.z() == 6).toList();
        assertEquals(List.of(10, 11), beside.stream().map(VisibleBlock::y).toList());
        assertEquals(Blocks.STONE, beside.getFirst().state().getBlock());
        assertEquals(sides(Direction.EAST), beside.getFirst().sides());
    }

    @Test
    void sendsDarknessForWhatsInCavesAtTheEdgeOfTheExploredWorld() {
        // A cave in chunk 0, 0's ground, cut open where it meets the unexplored chunk to the east
        final var grids = new Grids()
            .fill(-16, 0, -16, 31, 30, 31, Blocks.STONE)
            .unexplored(new ChunkPos(1, 0))
            .fill(8, 10, 4, 15, 12, 10, Blocks.AIR)
            .set(15, 10, 6, Blocks.SHORT_GRASS)
            .set(15, 10, 8, Blocks.WATER);

        final var visible = grids.visible();

        assertEquals(List.of(), of(visible, Blocks.SHORT_GRASS));
        assertEquals(List.of(), of(visible, Blocks.WATER));
        final var dark = of(visible, Blocks.VOID_AIR).stream().filter(block -> block.y() == 10).toList();
        assertEquals(List.of(4, 5, 6, 7, 8, 9, 10), dark.stream().map(VisibleBlock::z).toList());
        for (final var block : dark) {
            assertEquals(sides(Direction.EAST), block.sides());
        }
    }

    @Test
    void seesWhatDaylightReachesAtTheEdgeOfTheExploredWorld() {
        final var visible = sea().unexplored(new ChunkPos(1, 0)).visible();

        final var edge = of(visible, Blocks.WATER).stream().filter(block -> block.x() == 15 && block.y() == 5).toList();
        assertEquals(16, edge.size());
        for (final var block : edge) {
            assertEquals(sides(Direction.EAST), block.sides() & EVERY_SIDE);
        }
    }

    @Test
    void seesTheGroundUnderFloatingBuilds() {
        // Daylight only spreads 15 blocks in from the edges, so it doesn't reach the ground under
        // the middle, but that can be seen from the sky at an angle
        final var visible = ground().fill(-12, 40, -12, 27, 40, 27, Blocks.STONE).visible();

        assertEquals(16 * 16, of(visible, Blocks.STONE).stream().filter(block -> block.y() == 10).count());
        assertEquals(List.of(), of(visible, Blocks.VOID_AIR));
    }

    @Test
    void leavesOutCavernsThatGoPastTheChunksAroundTheTile() {
        // It's sealed, apart from where it goes past the chunks that are read, at the grid's west
        // edge, so lines of sight can only leave it there
        final var grids = new Grids()
            .fill(-16, 0, -16, 31, 50, 31, Blocks.STONE)
            .fill(-16, 2, 0, 8, 40, 15, Blocks.AIR)
            .set(4, 2, 8, Blocks.DIAMOND_BLOCK);

        assertEquals(List.of(), of(grids.visible(), Blocks.DIAMOND_BLOCK));
    }

    @Test
    void sendsNoDarknessUnderWhatCoversIt() {
        final var grids = ground().set(6, 11, 6, Blocks.MOSS_CARPET);

        assertEquals(List.of(), of(grids.visible(), Blocks.VOID_AIR));
    }

    @Test
    void sendsNoDarknessOnCaveMaps() {
        final var visible = tunnel().visible(MapKind.CAVE, Grids.HEIGHT.getMaxY());

        assertEquals(List.of(), of(visible, Blocks.VOID_AIR));
    }

    @Test
    void leavesOutBlocksThatAreNeverDrawn() {
        final var grids = new Grids().set(4, 10, 4, Blocks.BARRIER).set(8, 10, 8, Blocks.LIGHT);

        assertEquals(List.of(), grids.visible());
    }

    @Test
    void seesIntoRoomsWithAWindow() {
        final var grids = ground()
            .fill(4, 8, 4, 8, 9, 8, Blocks.AIR)
            .set(6, 10, 6, Blocks.GLASS)
            .set(4, 8, 4, Blocks.DIAMOND_BLOCK);

        assertEquals(1, of(grids.visible(), Blocks.DIAMOND_BLOCK).size());
    }

    @Test
    void seesTheSeaFloor() {
        final var grids = ground().fill(0, 11, 0, 15, 50, 15, Blocks.WATER);

        assertEquals(16 * 16, of(grids.visible(), Blocks.STONE).size());
    }

    @Test
    void leavesOutWaterInsideWater() {
        final var visible = sea().visible();

        // The bottom layer's lower side is the bottom of the world, which can't be seen
        assertEquals(16 * 16, visible.stream().filter(block -> block.y() == 10).count());
        assertEquals(16 * 16, visible.stream().filter(block -> block.y() == 1).count());
        assertEquals(2 * 16 * 16, visible.size());
    }

    @Test
    void leavesOutWaterThatOnlyTouchesOtherWater() {
        final var fence = Blocks.OAK_FENCE.defaultBlockState().setValue(BlockStateProperties.WATERLOGGED, true);
        final var flowing = Blocks.WATER.defaultBlockState().setValue(LiquidBlock.LEVEL, 3);
        for (final var wet : List.of(Blocks.SEAGRASS.defaultBlockState(), fence, flowing)) {
            final var visible = sea().set(6, 5, 6, wet).visible();

            assertEquals(2 * 16 * 16, of(visible, Blocks.WATER).size(), () -> "Water sent around " + wet);
        }
    }

    @Test
    void showsNoWaterOnBlocksDeepInWater() {
        final var seagrass = of(sea().set(6, 5, 6, Blocks.SEAGRASS).visible(), Blocks.SEAGRASS).getFirst();

        assertEquals(EVERY_SIDE | VisibleBlock.INSIDE, seagrass.sides());
        assertEquals(0, seagrass.waterSides());
    }

    @Test
    void showsWaterOnBlocksAtTheSurface() {
        final var seagrass = of(sea().set(6, 10, 6, Blocks.SEAGRASS).visible(), Blocks.SEAGRASS).getFirst();

        assertEquals(sides(Direction.UP), seagrass.waterSides());
    }

    @Test
    void showsNoWaterOnSidesThatItsBlockCovers() {
        final var slab = Blocks.OAK_SLAB.defaultBlockState().setValue(BlockStateProperties.WATERLOGGED, true);
        final var visible = new Grids().set(4, 10, 4, slab).visible().getFirst();

        assertEquals(EVERY_SIDE, visible.sides() & EVERY_SIDE);
        assertEquals(EVERY_SIDE & ~sides(Direction.DOWN), visible.waterSides());
    }

    @Test
    void showsWaterOnBlocksWithNoLookOfTheirOwn() {
        final var barrier = Blocks.BARRIER.defaultBlockState().setValue(BlockStateProperties.WATERLOGGED, true);
        for (final var wet : List.of(Blocks.BUBBLE_COLUMN.defaultBlockState(), barrier)) {
            final var visible = new Grids().set(4, 10, 4, wet).visible().getFirst();

            assertEquals(EVERY_SIDE, visible.waterSides(), () -> "No water shown on " + wet);
        }
    }

    @Test
    void givesWaterItselfNoWaterSides() {
        final var visible = new Grids().set(4, 10, 4, Blocks.WATER).visible().getFirst();

        assertEquals(EVERY_SIDE | VisibleBlock.INSIDE, visible.sides());
        assertEquals(0, visible.waterSides());
    }

    @Test
    void seesSidesInTheNextChunk() {
        final var visible = new Grids().set(15, 10, 8, Blocks.STONE).visible();

        assertEquals(EVERY_SIDE, visible.getFirst().sides());
    }

    @Test
    void seesSidesNextToUnexploredChunks() {
        final var visible = new Grids().unexplored(new ChunkPos(1, 0)).set(15, 10, 8, Blocks.STONE).visible();

        assertEquals(EVERY_SIDE, visible.getFirst().sides());
    }

    @Test
    void marksTheInsideOfBlocksThatCanBeSeenThroughOrAround() {
        final var visible = new Grids().set(4, 10, 4, Blocks.TORCH).set(8, 10, 8, Blocks.GLASS).visible();

        assertEquals(EVERY_SIDE | VisibleBlock.INSIDE, of(visible, Blocks.TORCH).getFirst().sides());
        assertEquals(EVERY_SIDE | VisibleBlock.INSIDE, of(visible, Blocks.GLASS).getFirst().sides());
    }

    @Test
    void listsEachFacedSpaceOnce() {
        // The space between the two blocks is faced by both
        final var grid = new Grids().set(4, 10, 4, Blocks.STONE).set(6, 10, 4, Blocks.STONE).litAndSeen();

        final var light = ChunkSight.light(grid, Grids.CHUNK, ChunkSight.blocks(grid, Grids.CHUNK, MapKind.SURFACE));
        assertEquals(11, light.length);
    }

    @Test
    void listsLightFromTheBottomUpThenNorthToSouthThenWestToEast() {
        final var grid = new Grids().set(0, 10, 4, Blocks.STONE).set(2, 10, 4, Blocks.GLOWSTONE).litAndSeen();

        final var stone = List.of(new VisibleBlock(0, 10, 4, Blocks.STONE.defaultBlockState(), EVERY_SIDE, 0, 0));
        final var daylight = 15 << 4;
        assertArrayEquals(
            new byte[]{
                // Below, which is only lit from the sides, then north, west, east, south, and above
                (byte) (14 << 4 | 12),
                (byte) (daylight | 12),
                (byte) (daylight | 10),
                (byte) (daylight | 14),
                (byte) (daylight | 12),
                (byte) (daylight | 12)
            },
            ChunkSight.light(grid, Grids.CHUNK, stone)
        );
    }

    // Every visible side of its water is at its top or bottom
    private static Grids sea() {
        return new Grids().fill(-16, 1, -16, 31, 10, 31, Blocks.WATER);
    }

    private static Grids ground() {
        return new Grids().fill(-16, 0, -16, 31, 10, 31, Blocks.STONE);
    }

    // A shaft down from the surface at 0, 0, to a tunnel two blocks high going east to the chunk's
    // edge
    private static Grids tunnel() {
        return ground().fill(0, 2, 0, 0, 10, 0, Blocks.AIR).fill(1, 2, 0, 15, 3, 0, Blocks.AIR);
    }

    // A room in the ground, with a diamond block on its floor
    private static Grids room(BlockState roof) {
        return ground()
            .fill(4, 7, 4, 8, 9, 8, Blocks.AIR)
            .fill(4, 10, 4, 8, 10, 8, roof)
            .set(6, 7, 6, Blocks.DIAMOND_BLOCK);
    }

    private static List<VisibleBlock> of(List<VisibleBlock> visible, Block block) {
        return visible.stream().filter(seen -> seen.state().is(block)).toList();
    }

    private static int sides(Direction side) {
        return 1 << side.ordinal();
    }
}
