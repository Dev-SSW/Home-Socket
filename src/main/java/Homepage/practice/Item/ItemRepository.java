package Homepage.practice.Item;

import Homepage.practice.Item.DTO.ItemResponse;
import Homepage.practice.Item.DTO.ItemResponseCategory;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ItemRepository extends JpaRepository<Item, Long> {
    /** 이미지 교체/삭제와 상품 삭제를 직렬화하여 같은 상품의 객체 키 변경 충돌을 막는다. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from Item i where i.id = :id")
    Optional<Item> findImageItemForUpdate(@Param("id") Long id);

    /** 정리 대상 객체가 상품에 연결되어 있으면 OCI에서 삭제하지 않기 위한 참조 확인이다. */
    boolean existsByImageKey(String imageKey);

    /** 전체 아이템 조회 */
    @Query("select new Homepage.practice.Item.DTO.ItemResponse(i.id, i.name, i.stock, i.itemPrice, i.avgStar, i.imageKey) from Item i")
    Page<ItemResponse> findAllItem(Pageable pageable);

    /** 카테고리별 아이템 조회 */
    @Query("select new Homepage.practice.Item.DTO.ItemResponseCategory(" +
            "i.id, i.name, i.stock, i.itemPrice, i.avgStar, " +
            "c.id, c.name, i.imageKey) " +
            "from Item i join i.category c " +
            "where c.id = :categoryId")
    Page<ItemResponseCategory> findItemsByCategory(@Param("categoryId") Long categoryId, Pageable pageable);

    /** 카테고리와 하위 카테고리별 아이템 조회 */
    @Query("select new Homepage.practice.Item.DTO.ItemResponseCategory(" +
            "i.id, i.name, i.stock, i.itemPrice, i.avgStar, " +
            "c.id, c.name, i.imageKey) " +
            "from Item i join i.category c " +
            "where c.id in :categoryIds")
    Page<ItemResponseCategory> findItemsByCategoryIds(@Param("categoryIds") List<Long> categoryIds, Pageable pageable);

    /** 주문 시 재고 차감을 위한 상품 row lock */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from Item i where i.id in :itemIds order by i.id asc")
    List<Item> findAllByIdInForUpdate(@Param("itemIds") List<Long> itemIds);
}
