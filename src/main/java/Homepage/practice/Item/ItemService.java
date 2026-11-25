package Homepage.practice.Item;

import Homepage.practice.Category.Category;
import Homepage.practice.Category.CategoryRepository;
import Homepage.practice.Common.DTO.PageResponse;
import Homepage.practice.Exception.CategoryNotFound;
import Homepage.practice.Exception.ItemNotFound;
import Homepage.practice.Item.DTO.ItemRequest;
import Homepage.practice.Item.DTO.ItemResponse;
import Homepage.practice.Item.DTO.ItemResponseCategory;
import Homepage.practice.Item.DTO.ItemUpdateRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ItemService {
    private final ItemRepository itemRepository;
    private final CategoryRepository categoryRepository;

    /** 상품 생성 */
    @Transactional
    @CacheEvict(
            cacheNames = {"getItem", "getAllItem", "getItemsByCategory"},
            allEntries = true
    )
    public ItemResponse createItem(Long categoryId, ItemRequest request) {
        Category category = categoryRepository.findById(categoryId)
                .orElseThrow(() -> new CategoryNotFound("아이디에 해당하는 카테고리가 없습니다."));
        Item item = Item.createItem(category, request);
        itemRepository.save(item);
        return ItemResponse.fromEntity(item);
    }

    /** 전체 상품 조회 */
    @Cacheable(
            cacheNames = "getAllItem",
            key = "#pageable.pageNumber + ':' + #pageable.pageSize + ':' + #pageable.sort.toString()"
    )
    public PageResponse<ItemResponse> getAllItem(Pageable pageable) {
        Page<ItemResponse> page = itemRepository.findAllItem(pageable);
        return PageResponse.from(page);
    }

    /** 특정 상품 조회 */
    @Cacheable(cacheNames = "getItem", key = "#itemId")
    public ItemResponse getItem(Long itemId) {
        Item item = itemRepository.findById(itemId)
                .orElseThrow(() -> new ItemNotFound("아이디에 해당하는 아이템이 없습니다."));
        return ItemResponse.fromEntity(item);
    }

    /** 카테고리 별 아이템 조회 */
    @Cacheable(
            cacheNames = "getItemsByCategory",
            key = "#categoryId + ':' + #pageable.pageNumber + ':' + #pageable.pageSize + ':' + #pageable.sort.toString()"
    )
    public PageResponse<ItemResponseCategory> getItemsByCategory(Long categoryId, Pageable pageable) {
        Category category = categoryRepository.findById(categoryId)
                .orElseThrow(() -> new CategoryNotFound("아이디에 해당하는 카테고리가 없습니다."));
        List<Long> categoryIds = collectCategoryIds(category);
        Page<ItemResponseCategory> page = itemRepository.findItemsByCategoryIds(categoryIds, pageable);
        return PageResponse.from(page);
    }

    private List<Long> collectCategoryIds(Category category) {
        List<Long> categoryIds = new ArrayList<>();
        categoryIds.add(category.getId());

        for (Category child : category.getChildren()) {
            categoryIds.addAll(collectCategoryIds(child));
        }

        return categoryIds;
    }

    /** 상품 수정하기 */
    @Transactional
    @CacheEvict(
            // 상품명 변경 시 리뷰에서는 예전 상품명을 들고 있을 수 있음
            cacheNames = {"getItem", "getAllItem", "getItemsByCategory", "getReview", "getItemReview"},
            allEntries = true
    )
    public ItemResponse updateItem(Long itemId, ItemUpdateRequest request) {
        Item item = itemRepository.findById(itemId)
                .orElseThrow(() -> new ItemNotFound("아이디에 해당하는 아이템이 없습니다."));
        item.updateItem(request);
        return ItemResponse.fromEntity(item);
    }

    /** 상품 삭제하기 */
    @Transactional
    @CacheEvict(
            // 상품명 삭제 시 리뷰에서는 예전 상품명을 들고 있을 수 있음
            cacheNames = {"getItem", "getAllItem", "getItemsByCategory", "getReview", "getItemReview"},
            allEntries = true
    )
    public String deleteItem(Long itemId) {
        Item item = itemRepository.findImageItemForUpdate(itemId)
                .orElseThrow(() -> new ItemNotFound("아이디에 해당하는 아이템이 없습니다."));
        // DB 커밋이 성공한 뒤 반환된 키로 OCI 파일을 정리
        String imageKey = item.getImageKey();
        itemRepository.delete(item);
        return imageKey;
    }
}
