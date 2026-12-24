import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CreateOutlineNodeDto, ReorderOutlineNodeDto, UpdateOutlineNodeDto } from "./dto/outline.dto";
import { CreateStoryEntityDto, UpdateStoryEntityDto } from "./dto/story-entity.dto";
import { CreateCharacterStateDto, UpdateCharacterStateDto } from "./dto/character-state.dto";
import { CreateStoryMemoryDto, UpdateStoryMemoryDto } from "./dto/story-memory.dto";
import { StoryBibleService } from "./story-bible.service";

@UseGuards(AuthGuard)
@Controller("projects/:projectId")
export class StoryBibleController {
  constructor(private readonly storyBible: StoryBibleService) {}

  @Get("outline")
  listOutline(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.storyBible.listOutline(req.user.sub, projectId);
  }

  @Post("outline")
  createOutline(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Body() body: CreateOutlineNodeDto) {
    return this.storyBible.createOutline(req.user.sub, projectId, body);
  }

  @Patch("outline/:nodeId")
  updateOutline(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("nodeId") nodeId: string, @Body() body: UpdateOutlineNodeDto) {
    return this.storyBible.updateOutline(req.user.sub, projectId, nodeId, body);
  }

  @Post("outline/:nodeId/reorder")
  reorderOutline(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("nodeId") nodeId: string, @Body() body: ReorderOutlineNodeDto) {
    return this.storyBible.reorderOutline(req.user.sub, projectId, nodeId, body.direction);
  }

  @Delete("outline/:nodeId")
  deleteOutline(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("nodeId") nodeId: string) {
    return this.storyBible.deleteOutline(req.user.sub, projectId, nodeId);
  }

  @Get("story-bible")
  listEntities(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.storyBible.listEntities(req.user.sub, projectId);
  }

  @Post("story-bible")
  createEntity(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Body() body: CreateStoryEntityDto) {
    return this.storyBible.createEntity(req.user.sub, projectId, body);
  }

  @Patch("story-bible/:entityId")
  updateEntity(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("entityId") entityId: string, @Body() body: UpdateStoryEntityDto) {
    return this.storyBible.updateEntity(req.user.sub, projectId, entityId, body);
  }

  @Get("story-bible/:entityId/states")
  listCharacterStates(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("entityId") entityId: string) {
    return this.storyBible.listCharacterStates(req.user.sub, projectId, entityId);
  }

  @Post("story-bible/:entityId/states")
  createCharacterState(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("entityId") entityId: string, @Body() body: CreateCharacterStateDto) {
    return this.storyBible.createCharacterState(req.user.sub, projectId, entityId, body);
  }

  @Patch("story-bible/:entityId/states/:stateId")
  updateCharacterState(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("entityId") entityId: string, @Param("stateId") stateId: string, @Body() body: UpdateCharacterStateDto) {
    return this.storyBible.updateCharacterState(req.user.sub, projectId, entityId, stateId, body);
  }

  @Delete("story-bible/:entityId/states/:stateId")
  deleteCharacterState(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("entityId") entityId: string, @Param("stateId") stateId: string) {
    return this.storyBible.deleteCharacterState(req.user.sub, projectId, entityId, stateId);
  }

  @Get("story-memories")
  listStoryMemories(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.storyBible.listStoryMemories(req.user.sub, projectId);
  }

  @Post("story-memories")
  createStoryMemory(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Body() body: CreateStoryMemoryDto) {
    return this.storyBible.createStoryMemory(req.user.sub, projectId, body);
  }

  @Patch("story-memories/:memoryId")
  updateStoryMemory(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("memoryId") memoryId: string, @Body() body: UpdateStoryMemoryDto) {
    return this.storyBible.updateStoryMemory(req.user.sub, projectId, memoryId, body);
  }

  @Delete("story-memories/:memoryId")
  deleteStoryMemory(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("memoryId") memoryId: string) {
    return this.storyBible.deleteStoryMemory(req.user.sub, projectId, memoryId);
  }
  @Delete("story-bible/:entityId")
  deleteEntity(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("entityId") entityId: string) {
    return this.storyBible.deleteEntity(req.user.sub, projectId, entityId);
  }
}
